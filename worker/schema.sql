CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY, pk TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS nonces(nonce TEXT PRIMARY KEY, ts INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS nonce_age ON nonces(ts);
CREATE TABLE IF NOT EXISTS contacts(owner TEXT, peer TEXT, state TEXT NOT NULL, PRIMARY KEY(owner,peer));
CREATE INDEX IF NOT EXISTS incoming ON contacts(peer,state);
CREATE TABLE IF NOT EXISTS prekeys(tag TEXT PRIMARY KEY, owner TEXT, pub TEXT, sig TEXT, used INTEGER DEFAULT 0);
CREATE INDEX IF NOT EXISTS available ON prekeys(owner,used);
CREATE TABLE IF NOT EXISTS inbox(mid TEXT PRIMARY KEY, sender TEXT, recipient TEXT, tag TEXT UNIQUE, enc TEXT, ct TEXT, sig TEXT);
CREATE INDEX IF NOT EXISTS delivery ON inbox(recipient);
CREATE TRIGGER IF NOT EXISTS consume AFTER INSERT ON inbox
BEGIN
 UPDATE prekeys SET used=1,pub=NULL,sig=NULL WHERE tag=NEW.tag;
END;
CREATE TABLE IF NOT EXISTS reports(reporter TEXT, subject TEXT, reason TEXT, created INTEGER, PRIMARY KEY(reporter,subject));
CREATE TABLE IF NOT EXISTS global_posts(mid TEXT PRIMARY KEY, author TEXT NOT NULL, body TEXT NOT NULL, created INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS global_recent ON global_posts(created);
CREATE INDEX IF NOT EXISTS global_author ON global_posts(author,created);
CREATE TABLE IF NOT EXISTS device_events(seq INTEGER PRIMARY KEY AUTOINCREMENT, owner TEXT NOT NULL, eid TEXT NOT NULL, iv TEXT NOT NULL, ct TEXT NOT NULL, created INTEGER NOT NULL, UNIQUE(owner,eid));
CREATE INDEX IF NOT EXISTS device_cursor ON device_events(owner,seq);
