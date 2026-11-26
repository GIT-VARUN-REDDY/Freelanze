'use strict';
const { HttpError } = require('../errors');
const { V, Q } = require('../validate');
const { tx } = require('../db');
const L = require('../lib');
const emailSvc = require('../email');

const { prep, now, created, route } = L;

function memberOr404(db, threadId, userId) {
  const m = prep(db, 'SELECT last_read_id FROM thread_members WHERE thread_id=? AND user_id=?').get(threadId, userId);
  if (!m) throw new HttpError(404, 'not_found', 'Conversation not found');
  return m;
}

module.exports = [
  route('GET', '/api/threads', (c) => {
    const rows = prep(c.db, `
      SELECT t.id,t.subject,u.id AS other_id,u.name AS other_name,
             (SELECT body FROM messages m WHERE m.thread_id=t.id ORDER BY m.id DESC LIMIT 1) AS last_body,
             (SELECT created_at FROM messages m WHERE m.thread_id=t.id ORDER BY m.id DESC LIMIT 1) AS last_at,
             (SELECT COUNT(*) FROM messages m WHERE m.thread_id=t.id AND m.sender_id<>? AND m.id>tm.last_read_id) AS unread,
             t.created_at
      FROM thread_members tm
      JOIN threads t ON t.id=tm.thread_id
      JOIN thread_members o ON o.thread_id=t.id AND o.user_id<>tm.user_id
      JOIN users u ON u.id=o.user_id
      WHERE tm.user_id=? ORDER BY COALESCE(last_at,t.created_at) DESC LIMIT 100`).all(c.user.id, c.user.id);
    return { threads: rows.map((r) => ({ id: r.id, subject: r.subject, other: { id: r.other_id, name: r.other_name }, last_body: r.last_body, last_at: r.last_at, unread: r.unread })) };
  }),

  route('POST', '/api/threads', (c) => {
    const b = V.obj(c.body);
    const userId = V.int(b, 'user_id', { min: 1 });
    const subject = V.str(b, 'subject', { min: 0, max: 100, optional: true }) || '';
    const body = V.str(b, 'body', { min: 1, max: 2000, multiline: true });
    if (userId === c.user.id) throw new HttpError(400, 'validation_error', 'You cannot message yourself', { user_id: 'Choose another person' });
    return created(tx(c.db, () => {
      if (!prep(c.db, 'SELECT 1 FROM users WHERE id=? AND deleted_at IS NULL').get(userId)) throw new HttpError(404, 'not_found', 'Person not found');
      let t = prep(c.db, 'SELECT a.thread_id AS id FROM thread_members a JOIN thread_members b ON b.thread_id=a.thread_id AND b.user_id=? WHERE a.user_id=? LIMIT 1').get(userId, c.user.id);
      let threadId;
      if (t) {
        threadId = t.id;
        if (subject) prep(c.db, 'UPDATE threads SET subject=? WHERE id=?').run(subject, threadId);
      } else {
        threadId = Number(prep(c.db, 'INSERT INTO threads(subject,created_at) VALUES(?,?)').run(subject, now()).lastInsertRowid);
        prep(c.db, 'INSERT INTO thread_members(thread_id,user_id) VALUES(?,?)').run(threadId, c.user.id);
        prep(c.db, 'INSERT INTO thread_members(thread_id,user_id) VALUES(?,?)').run(threadId, userId);
      }
      const mid = Number(prep(c.db, 'INSERT INTO messages(thread_id,sender_id,body,created_at) VALUES(?,?,?,?)').run(threadId, c.user.id, body, now()).lastInsertRowid);
      return { thread_id: threadId, message_id: mid };
    }));
  }, { limit: { name: 'message', max: 30, windowMs: 60e3, by: 'user' } }),

  route('GET', '/api/threads/:id/messages', (c) => {
    const tid = +c.params.id;
    memberOr404(c.db, tid, c.user.id);
    // With ?after=<id> (polling) only the other person's new messages are returned; the sender already has their own.
    const after = Q.int(c.query, 'after', { def: 0 });
    const polling = c.query.after !== undefined;
    // Opening a thread returns the newest 200 messages (oldest first); polling returns what arrived since `after`.
    const rows = polling
      ? prep(c.db, 'SELECT id,sender_id,body,created_at FROM messages WHERE thread_id=? AND id>? AND sender_id<>? ORDER BY id ASC LIMIT 200').all(tid, after, c.user.id)
      : prep(c.db, 'SELECT * FROM (SELECT id,sender_id,body,created_at FROM messages WHERE thread_id=? AND id>? ORDER BY id DESC LIMIT 200) ORDER BY id ASC').all(tid, after);
    if (rows.length) prep(c.db, 'UPDATE thread_members SET last_read_id=MAX(last_read_id,?) WHERE thread_id=? AND user_id=?').run(rows[rows.length - 1].id, tid, c.user.id);
    const t = prep(c.db, 'SELECT subject FROM threads WHERE id=?').get(tid);
    return { subject: t.subject, messages: rows.map((r) => ({ id: r.id, mine: r.sender_id === c.user.id, body: r.body, created_at: r.created_at })) };
  }),

  route('POST', '/api/threads/:id/messages', (c) => {
    const tid = +c.params.id;
    const body = V.str(V.obj(c.body), 'body', { min: 1, max: 2000, multiline: true });
    memberOr404(c.db, tid, c.user.id);
    const other = prep(c.db, 'SELECT u.id,u.email,u.deleted_at FROM thread_members tm JOIN users u ON u.id=tm.user_id WHERE tm.thread_id=? AND tm.user_id<>?').get(tid, c.user.id);
    if (!other || other.deleted_at) throw new HttpError(409, 'recipient_gone', 'This person has closed their account');
    const id = Number(prep(c.db, 'INSERT INTO messages(thread_id,sender_id,body,created_at) VALUES(?,?,?,?)').run(tid, c.user.id, body, now()).lastInsertRowid);
    if (other.email) {
      emailSvc.sendEmail(c.cfg, {
        to: other.email,
        subject: `New message from ${c.user.name} on Freelanze`,
        text: `${c.user.name} sent you a message: "${body.slice(0, 120)}"`,
        url: `${emailSvc.baseUrl(c)}/messages?t=${tid}`,
      });
    }
    return created({ message: { id, mine: true, body, created_at: now() } });
  }, { limit: { name: 'message', max: 30, windowMs: 60e3, by: 'user' } }),

  route('GET', '/api/notifications', (c) => ({
    items: prep(c.db, 'SELECT id,body,read,created_at FROM notifications WHERE user_id=? ORDER BY id DESC LIMIT 30').all(c.user.id)
      .map((n) => ({ id: n.id, body: n.body, read: !!n.read, created_at: n.created_at })),
  })),

  route('POST', '/api/notifications/read', (c) => {
    prep(c.db, 'UPDATE notifications SET read=1 WHERE user_id=? AND read=0').run(c.user.id);
    return { ok: true };
  }),
];
