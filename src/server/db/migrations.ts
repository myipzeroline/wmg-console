// src/server/db/migrations.ts
/**
 * Schema this app owns. Append only. Times are epoch ms, money integer satang.
 * Staff ids are copied from `users.id` (see import-staff.ts), so `employees.id` is also the value
 * historical `actor_id` / `created_by` columns hold.
 *
 * The member tables (users, deposits, …) came with the database this site was copied from
 * (scripts/copy-db.mjs). The member site (../genz-app) has no migrator of its own: the tables it needs
 * beyond those are created here (game_*, member_checkins, member_redemptions).
 */
import { LOBBY_SEED } from "./lobby-seed";

export interface Migration {
  version: number;
  name: string;
  statements: string[];
}

const T = "ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci";

/** A string literal for seed rows written in SQL (fixed data from this repository, never input). */
const sqlText = (v: string) => `'${v.replace(/\\/g, "\\\\").replace(/'/g, "''")}'`;

/** The lobby's launch list as one INSERT (migration 16). */
function lobbySeed(): string {
  const now = Date.UTC(2026, 11, 11);
  const rows = LOBBY_SEED.map(
    (g) => `(${sqlText(g.name)}, ${sqlText(g.category)}, ${sqlText(g.image)}, ${sqlText(g.blurb)}, ${sqlText(JSON.stringify(g.i18n))}, ${g.hue}, ${g.sort}, 1, ${now}, ${now})`,
  );
  return `INSERT INTO lobby_games (name, category, image, blurb, i18n, hue, sort, active, created_at, updated_at) VALUES\n${rows.join(",\n")}`;
}

export const MIGRATIONS: Migration[] = [
  {
    version: 1,
    name: "employee schema",
    statements: [
      `CREATE TABLE IF NOT EXISTS employee_roles (
        id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
        name VARCHAR(60) NOT NULL,
        description VARCHAR(200) NOT NULL DEFAULT '',
        permissions TEXT NOT NULL,
        is_owner TINYINT(1) NOT NULL DEFAULT 0,
        created_at BIGINT NOT NULL,
        updated_at BIGINT NOT NULL,
        UNIQUE KEY employee_roles_name (name)
      ) ${T}`,
      `CREATE TABLE IF NOT EXISTS employees (
        id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
        username VARCHAR(40) NOT NULL,
        password_hash VARCHAR(200) NOT NULL,
        name VARCHAR(100) NOT NULL DEFAULT '',
        status ENUM('active','suspended') NOT NULL DEFAULT 'active',
        employee_role_id INT NULL,
        totp_secret VARCHAR(64) NULL,
        totp_enabled TINYINT(1) NOT NULL DEFAULT 0,
        totp_last_step BIGINT NULL,
        must_change_password TINYINT(1) NOT NULL DEFAULT 0,
        note VARCHAR(255) NULL,
        created_at BIGINT NOT NULL,
        last_login_at BIGINT NULL,
        last_ip VARCHAR(45) NULL,
        UNIQUE KEY employees_username (username),
        CONSTRAINT employees_role_fk FOREIGN KEY (employee_role_id) REFERENCES employee_roles (id)
      ) ${T}`,
      `CREATE TABLE IF NOT EXISTS employee_sessions (
        token_hash CHAR(64) NOT NULL PRIMARY KEY,
        employee_id INT NOT NULL,
        created_at BIGINT NOT NULL,
        expires_at BIGINT NOT NULL,
        last_seen_at BIGINT NOT NULL,
        ip VARCHAR(45) NULL,
        user_agent VARCHAR(255) NULL,
        KEY employee_sessions_employee (employee_id),
        KEY employee_sessions_expires (expires_at),
        CONSTRAINT employee_sessions_fk FOREIGN KEY (employee_id) REFERENCES employees (id) ON DELETE CASCADE
      ) ${T}`,
      `CREATE TABLE IF NOT EXISTS employee_session_ends (
        token_hash CHAR(64) NOT NULL PRIMARY KEY,
        employee_id INT NOT NULL,
        reason VARCHAR(20) NOT NULL,
        ended_at BIGINT NOT NULL,
        by_ip VARCHAR(45) NULL,
        KEY employee_session_ends_at (ended_at),
        KEY employee_session_ends_employee (employee_id)
      ) ${T}`,
      `CREATE TABLE IF NOT EXISTS employee_login_challenges (
        token_hash CHAR(64) NOT NULL PRIMARY KEY,
        employee_id INT NOT NULL,
        next_path VARCHAR(200) NOT NULL DEFAULT '/',
        attempts INT NOT NULL DEFAULT 0,
        expires_at BIGINT NOT NULL,
        KEY employee_login_challenges_expires (expires_at),
        CONSTRAINT employee_login_challenges_fk FOREIGN KEY (employee_id) REFERENCES employees (id) ON DELETE CASCADE
      ) ${T}`,
      `CREATE TABLE IF NOT EXISTS employee_login_attempts (
        id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
        identifier VARCHAR(100) NOT NULL,
        ip VARCHAR(45) NULL,
        at BIGINT NOT NULL,
        KEY employee_login_attempts_ident (identifier, at),
        KEY employee_login_attempts_ip (ip, at)
      ) ${T}`,
      `CREATE TABLE IF NOT EXISTS employee_auth_log (
        id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
        employee_id INT NULL,
        identifier VARCHAR(100) NULL,
        event VARCHAR(30) NOT NULL,
        ip VARCHAR(45) NULL,
        user_agent VARCHAR(255) NULL,
        created_at BIGINT NOT NULL,
        KEY employee_auth_log_employee (employee_id, created_at),
        KEY employee_auth_log_created (created_at)
      ) ${T}`,
    ],
  },
  {
    version: 2,
    name: "employee avatar",
    statements: ["ALTER TABLE employees ADD COLUMN IF NOT EXISTS avatar VARCHAR(16) NULL"],
  },
  {
    // A deleted account keeps its row, so history still names who did what.
    version: 3,
    name: "employee deletion",
    statements: ["ALTER TABLE employees ADD COLUMN IF NOT EXISTS deleted_at BIGINT NULL"],
  },
  {
    // The linked LINE account: one row of state shared by the back office and the worker, and the
    // library's session (encrypted).
    version: 4,
    name: "line connection",
    statements: [
      `CREATE TABLE IF NOT EXISTS line_connection (
        id TINYINT NOT NULL PRIMARY KEY,
        wanted TINYINT(1) NOT NULL DEFAULT 0,
        status VARCHAR(16) NOT NULL DEFAULT 'disconnected',
        requested_at BIGINT NOT NULL DEFAULT 0,
        qr_url VARCHAR(1000) NULL,
        pincode VARCHAR(12) NULL,
        display_name VARCHAR(100) NULL,
        error VARCHAR(20) NULL,
        worker_seen_at BIGINT NULL
      ) ${T}`,
      `CREATE TABLE IF NOT EXISTS line_session (
        name VARCHAR(190) NOT NULL PRIMARY KEY,
        value MEDIUMTEXT NOT NULL
      ) ${T}`,
    ],
  },
  {
    // Friends of the linked account, who of them is recorded, and the messages received from those.
    version: 5,
    name: "line chats",
    statements: [
      `CREATE TABLE IF NOT EXISTS line_contacts (
        mid VARCHAR(40) NOT NULL PRIMARY KEY,
        name VARCHAR(100) NOT NULL DEFAULT '',
        friend TINYINT(1) NOT NULL DEFAULT 0,
        recorded TINYINT(1) NOT NULL DEFAULT 0,
        updated_at BIGINT NOT NULL
      ) ${T}`,
      `CREATE TABLE IF NOT EXISTS line_messages (
        message_id VARCHAR(32) NOT NULL PRIMARY KEY,
        mid VARCHAR(40) NOT NULL,
        type VARCHAR(16) NOT NULL,
        text TEXT NULL,
        sent_at BIGINT NOT NULL,
        unsent_at BIGINT NULL,
        created_at BIGINT NOT NULL,
        KEY line_messages_chat (mid, sent_at),
        KEY line_messages_sent (sent_at)
      ) ${T}`,
    ],
  },
  {
    // Only chosen people are kept (and, for their name, those whose messages are still stored).
    version: 6,
    name: "line contacts chosen only",
    statements: [
      "DELETE FROM line_contacts WHERE recorded = 0 AND NOT EXISTS (SELECT 1 FROM line_messages m WHERE m.mid = line_contacts.mid)",
      "ALTER TABLE line_contacts DROP COLUMN IF EXISTS friend",
    ],
  },
  {
    // The friend list is read from LINE only when the owner asks for it.
    version: 7,
    name: "line contacts on demand",
    statements: ["ALTER TABLE line_connection ADD COLUMN IF NOT EXISTS contacts_asked_at BIGINT NOT NULL DEFAULT 0"],
  },
  {
    // The message as received, as JSON, so nothing about it is lost to the columns above.
    version: 8,
    name: "line message json",
    statements: ["ALTER TABLE line_messages ADD COLUMN IF NOT EXISTS raw MEDIUMTEXT NULL AFTER text"],
  },
  {
    // Cards saved before their summary was shown.
    version: 9,
    name: "line card summaries",
    statements: [
      `UPDATE line_messages SET text = LEFT(JSON_VALUE(raw, '$.contentMetadata.ALT_TEXT'), 10000)
       WHERE type IN ('FLEX', 'RICH') AND text IS NULL AND raw IS NOT NULL`,
    ],
  },
  {
    // Was the lottery's payout holds; the lottery is gone, so it creates nothing. Kept so versions stay put.
    version: 10,
    name: "payout holds (removed with the lottery)",
    statements: [],
  },
  {
    // What each member was paid back for the net loss of a week; the key makes paying idempotent.
    version: 11,
    name: "weekly cashback",
    statements: [
      `CREATE TABLE IF NOT EXISTS cashback_weekly (
        user_id INT NOT NULL,
        week_key CHAR(10) NOT NULL,
        net_loss BIGINT NOT NULL,
        bp INT NOT NULL,
        amount BIGINT NOT NULL,
        created_at BIGINT NOT NULL,
        PRIMARY KEY (user_id, week_key),
        KEY cashback_weekly_week (week_key)
      ) ${T}`,
    ],
  },
  {
    // pussy888: one game account per member (the username and password they sign in to the pussy888
    // app with; the password encrypted with GAME_SECRET_KEY) and every credit transfer into or out of it.
    // A transfer row is written before the API is called, so an answer lost on the way is found again
    // by its order id (getOrder) instead of being guessed.
    version: 12,
    name: "pussy888 accounts and transfers",
    statements: [
      `CREATE TABLE IF NOT EXISTS game_accounts (
        user_id INT NOT NULL PRIMARY KEY,
        username VARCHAR(40) NOT NULL,
        password_enc VARCHAR(255) NULL,
        status ENUM('active','disabled') NOT NULL DEFAULT 'active',
        created_at BIGINT NOT NULL,
        updated_at BIGINT NOT NULL,
        UNIQUE KEY game_accounts_username (username),
        CONSTRAINT game_accounts_user_fk FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
      ) ${T}`,
      `CREATE TABLE IF NOT EXISTS game_transfers (
        id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
        order_id VARCHAR(50) NOT NULL,
        user_id INT NOT NULL,
        username VARCHAR(40) NOT NULL,
        amount BIGINT NOT NULL,
        reason VARCHAR(20) NOT NULL,
        status ENUM('pending','done','failed','unknown','returned') NOT NULL DEFAULT 'pending',
        code INT NULL,
        message VARCHAR(255) NULL,
        game_balance BIGINT NULL,
        ref VARCHAR(40) NULL,
        actor_id INT NULL,
        checks INT NOT NULL DEFAULT 0,
        created_at BIGINT NOT NULL,
        updated_at BIGINT NOT NULL,
        finished_at BIGINT NULL,
        UNIQUE KEY game_transfers_order (order_id),
        KEY game_transfers_user (user_id, id),
        KEY game_transfers_status (status, updated_at),
        KEY game_transfers_created (created_at)
      ) ${T}`,
    ],
  },
  {
    // What each member bet and what the house won on a Bangkok day, read from the pussy888 reports.
    // counted_bets: the part of `bets` already taken off the member's turnover requirement.
    // aff_paid_at: when the referral commission on that day's bets was paid (finished days only).
    version: 13,
    name: "game daily stats",
    statements: [
      `CREATE TABLE IF NOT EXISTS game_daily_stats (
        day_key CHAR(10) NOT NULL,
        user_id INT NOT NULL,
        bets BIGINT NOT NULL DEFAULT 0,
        house_win BIGINT NOT NULL DEFAULT 0,
        counted_bets BIGINT NOT NULL DEFAULT 0,
        aff_paid_at BIGINT NULL,
        synced_at BIGINT NOT NULL,
        PRIMARY KEY (day_key, user_id),
        KEY game_daily_stats_user (user_id, day_key),
        KEY game_daily_stats_aff (aff_paid_at, day_key)
      ) ${T}`,
    ],
  },
  {
    // Daily check-ins and point-shop redemptions (the member site writes them, this app reports them).
    version: 14,
    name: "member check-ins and redemptions",
    statements: [
      `CREATE TABLE IF NOT EXISTS member_checkins (
        id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
        user_id INT NOT NULL,
        day_key CHAR(10) NOT NULL,
        streak_day TINYINT NOT NULL,
        points INT NOT NULL,
        created_at BIGINT NOT NULL,
        UNIQUE KEY member_checkins_day (user_id, day_key),
        KEY member_checkins_created (created_at)
      ) ${T}`,
      `CREATE TABLE IF NOT EXISTS member_redemptions (
        id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
        user_id INT NOT NULL,
        item_id VARCHAR(16) NOT NULL,
        day_key CHAR(10) NOT NULL,
        points INT NOT NULL,
        credit BIGINT NOT NULL,
        created_at BIGINT NOT NULL,
        KEY member_redemptions_user (user_id, day_key),
        KEY member_redemptions_item (item_id, day_key),
        KEY member_redemptions_created (created_at)
      ) ${T}`,
    ],
  },
  {
    // VIP levels members reached: one row per member and level, written with the level-up bonus, so
    // a bonus is paid once whatever runs twice.
    version: 15,
    name: "member levels",
    statements: [
      `CREATE TABLE IF NOT EXISTS member_levels (
        user_id INT NOT NULL,
        level TINYINT NOT NULL,
        name VARCHAR(40) NOT NULL,
        bets BIGINT NOT NULL,
        bonus BIGINT NOT NULL DEFAULT 0,
        created_at BIGINT NOT NULL,
        PRIMARY KEY (user_id, level),
        KEY member_levels_created (created_at),
        CONSTRAINT member_levels_user_fk FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
      ) ${T}`,
    ],
  },
  {
    // Pictures staff manage: the lobby's games (with covers) instead of a list in the member site's
    // code, a picture per promotion, and room for CDN addresses (domain/media-ref) where file names were.
    version: 16,
    name: "lobby games and pictures",
    statements: [
      "ALTER TABLE banners MODIFY image VARCHAR(255) NULL",
      "ALTER TABLE promotions ADD COLUMN IF NOT EXISTS image VARCHAR(255) NULL",
      `CREATE TABLE IF NOT EXISTS lobby_games (
        id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
        name VARCHAR(60) NOT NULL,
        category ENUM('hot','new','jackpot') NOT NULL,
        image VARCHAR(255) NOT NULL,
        blurb VARCHAR(200) NOT NULL DEFAULT '',
        i18n TEXT NULL,
        hue SMALLINT NOT NULL DEFAULT 30,
        sort INT NOT NULL DEFAULT 0,
        active TINYINT(1) NOT NULL DEFAULT 1,
        created_at BIGINT NOT NULL,
        updated_at BIGINT NOT NULL,
        KEY lobby_games_list (category, sort)
      ) ${T}`,
      lobbySeed(),
    ],
  },
  {
    version: 17,
    name: "payment gateways",
    statements: [
      // Keys are sealed (src/server/payments/secret.ts); callback_token is the random part of our callback addresses.
      `CREATE TABLE IF NOT EXISTS payment_gateways (
        id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
        provider VARCHAR(30) NOT NULL,
        name VARCHAR(60) NOT NULL,
        mode ENUM('sandbox','live') NOT NULL,
        api_key TEXT NULL,
        api_secret TEXT NULL,
        callback_token VARCHAR(64) NOT NULL,
        testers VARCHAR(600) NULL,
        min_amount BIGINT NOT NULL DEFAULT 0,
        max_amount BIGINT NOT NULL DEFAULT 0,
        active TINYINT(1) NOT NULL DEFAULT 0,
        sort INT NOT NULL DEFAULT 0,
        checked_at BIGINT NULL,
        check_result VARCHAR(255) NULL,
        created_at BIGINT NOT NULL,
        updated_at BIGINT NOT NULL,
        archived_at BIGINT NULL,
        UNIQUE KEY payment_gateways_token (callback_token),
        KEY payment_gateways_list (active, sort)
      ) ${T}`,
      // Callbacks as the member site received them (verified); the scheduler here acts on them. One row per transaction and status.
      `CREATE TABLE IF NOT EXISTS payment_events (
        id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
        gateway_id INT NOT NULL,
        kind ENUM('payin','payout') NOT NULL,
        txn_id VARCHAR(64) NOT NULL,
        status VARCHAR(30) NOT NULL,
        merchant_ref VARCHAR(80) NULL,
        body MEDIUMTEXT NOT NULL,
        request_id VARCHAR(100) NULL,
        received_at BIGINT NOT NULL,
        processed_at BIGINT NULL,
        result VARCHAR(255) NULL,
        UNIQUE KEY payment_events_once (gateway_id, kind, txn_id, status),
        KEY payment_events_todo (processed_at, id)
      ) ${T}`,
      `ALTER TABLE deposits
        ADD COLUMN IF NOT EXISTS method ENUM('bank','gateway') NOT NULL DEFAULT 'bank',
        ADD COLUMN IF NOT EXISTS gateway_id INT NULL,
        ADD COLUMN IF NOT EXISTS gateway_ref VARCHAR(80) NULL,
        ADD COLUMN IF NOT EXISTS gateway_txn_id VARCHAR(64) NULL,
        ADD COLUMN IF NOT EXISTS gateway_status VARCHAR(20) NULL,
        ADD COLUMN IF NOT EXISTS pay_url VARCHAR(2048) NULL,
        ADD COLUMN IF NOT EXISTS gateway_checked_at BIGINT NULL`,
      "ALTER TABLE deposits ADD UNIQUE KEY IF NOT EXISTS deposits_gateway_ref (gateway_ref)",
      "ALTER TABLE deposits ADD KEY IF NOT EXISTS deposits_gateway_txn (gateway_id, gateway_txn_id)",
      "ALTER TABLE deposits ADD KEY IF NOT EXISTS deposits_method (method, status)",
      "ALTER TABLE deposits ADD KEY IF NOT EXISTS deposits_gateway_check (method, gateway_checked_at)",
    ],
  },
  {
    version: 18,
    name: "payment gateway logos and payouts",
    statements: [
      // An uploaded logo (image reference); empty: the provider's built-in one.
      "ALTER TABLE payment_gateways ADD COLUMN IF NOT EXISTS logo VARCHAR(255) NULL",
      // How each withdrawal was paid: by a gateway payout (its reference, status, what it delivered) or by
      // staff by hand (their slip, the bank's reference, the address they approved from).
      `ALTER TABLE withdrawals
        ADD COLUMN IF NOT EXISTS payout_method ENUM('manual','gateway') NULL,
        ADD COLUMN IF NOT EXISTS payout_gateway_id INT NULL,
        ADD COLUMN IF NOT EXISTS payout_ref VARCHAR(80) NULL,
        ADD COLUMN IF NOT EXISTS payout_txn_id VARCHAR(64) NULL,
        ADD COLUMN IF NOT EXISTS payout_status VARCHAR(20) NULL,
        ADD COLUMN IF NOT EXISTS payout_by INT NULL,
        ADD COLUMN IF NOT EXISTS payout_at BIGINT NULL,
        ADD COLUMN IF NOT EXISTS payout_checked_at BIGINT NULL,
        ADD COLUMN IF NOT EXISTS payout_paid BIGINT NULL,
        ADD COLUMN IF NOT EXISTS payout_fee BIGINT NULL,
        ADD COLUMN IF NOT EXISTS slip VARCHAR(80) NULL,
        ADD COLUMN IF NOT EXISTS transfer_ref VARCHAR(64) NULL,
        ADD COLUMN IF NOT EXISTS reviewed_ip VARCHAR(45) NULL`,
      "ALTER TABLE withdrawals ADD UNIQUE KEY IF NOT EXISTS withdrawals_payout_ref (payout_ref)",
      "ALTER TABLE withdrawals ADD KEY IF NOT EXISTS withdrawals_payout (payout_status, payout_checked_at)",
    ],
  },
  {
    version: 19,
    name: "bank notices from LINE and Telegram notices",
    statements: [
      // The LINE account (a bank's official account) whose notifications report money coming into this bank
      // account, how to read them, and from when (messages before the binding are never read).
      `ALTER TABLE bank_accounts
        ADD COLUMN IF NOT EXISTS notify_source VARCHAR(10) NULL,
        ADD COLUMN IF NOT EXISTS notify_mid VARCHAR(40) NULL,
        ADD COLUMN IF NOT EXISTS notify_since BIGINT NULL`,
      "ALTER TABLE bank_accounts ADD KEY IF NOT EXISTS bank_accounts_notify (notify_mid)",
      // A bank deposit holds its amount on its account (match_slot = 1) while it can be paid and for a while
      // after, so MariaDB refuses a second deposit asking for the same amount there; notice_id is the bank
      // notice that paid it (each notice pays one deposit, each deposit is paid by one notice).
      `ALTER TABLE deposits
        ADD COLUMN IF NOT EXISTS match_slot TINYINT NULL,
        ADD COLUMN IF NOT EXISTS notice_id BIGINT NULL`,
      "ALTER TABLE deposits ADD UNIQUE KEY IF NOT EXISTS deposits_held_amount (bank_account_id, amount, match_slot)",
      "ALTER TABLE deposits ADD UNIQUE KEY IF NOT EXISTS deposits_notice (notice_id)",
      "ALTER TABLE deposits ADD KEY IF NOT EXISTS deposits_account_time (bank_account_id, created_at)",
      "ALTER TABLE deposits ADD KEY IF NOT EXISTS deposits_held (match_slot)",
      // Each LINE message from a bound bank account, read once: what it says, and what became of it.
      `CREATE TABLE IF NOT EXISTS bank_notices (
        id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
        line_message_id VARCHAR(32) NOT NULL,
        sender_mid VARCHAR(40) NOT NULL,
        source VARCHAR(10) NOT NULL,
        kind VARCHAR(12) NOT NULL,
        bank_account_id INT NULL,
        account_hint VARCHAR(30) NULL,
        amount BIGINT NULL,
        balance BIGINT NULL,
        bank_at BIGINT NULL,
        received_at BIGINT NOT NULL,
        from_name VARCHAR(120) NULL,
        from_account VARCHAR(30) NULL,
        from_bank VARCHAR(60) NULL,
        text TEXT NULL,
        fingerprint VARCHAR(100) NULL,
        status VARCHAR(10) NOT NULL,
        reason VARCHAR(30) NULL,
        deposit_id INT NULL,
        suggested_deposit_id INT NULL,
        matched_by VARCHAR(10) NULL,
        handled_by INT NULL,
        handled_at BIGINT NULL,
        handled_note VARCHAR(255) NULL,
        created_at BIGINT NOT NULL,
        UNIQUE KEY bank_notices_message (line_message_id),
        UNIQUE KEY bank_notices_fingerprint (fingerprint),
        UNIQUE KEY bank_notices_deposit (deposit_id),
        KEY bank_notices_status (status, id),
        KEY bank_notices_received (received_at)
      ) ${T}`,
      // Messages for the staff's Telegram chats, sent by the scheduler and tried again until they go (once per dedupe key).
      `CREATE TABLE IF NOT EXISTS telegram_outbox (
        id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
        chat VARCHAR(10) NOT NULL,
        dedupe VARCHAR(80) NOT NULL,
        text TEXT NOT NULL,
        status VARCHAR(8) NOT NULL DEFAULT 'pending',
        attempts INT NOT NULL DEFAULT 0,
        next_at BIGINT NOT NULL,
        sent_at BIGINT NULL,
        error VARCHAR(255) NULL,
        created_at BIGINT NOT NULL,
        UNIQUE KEY telegram_outbox_once (dedupe),
        KEY telegram_outbox_due (status, next_at)
      ) ${T}`,
    ],
  },
  {
    version: 20,
    name: "find a money movement by its reference",
    statements: [
      // Staff look a reference up (a pussy888 order, a gateway payin or payout, DP000123): an exact match, not a scan.
      "ALTER TABLE transactions ADD KEY IF NOT EXISTS tx_ref (ref)",
      // ...and see the pussy888 transfers a deposit or withdrawal made.
      "ALTER TABLE game_transfers ADD KEY IF NOT EXISTS game_transfers_ref (ref)",
      // A provider's own transaction number, without knowing which provider (deposits_gateway_txn needs it).
      "ALTER TABLE deposits ADD KEY IF NOT EXISTS deposits_txn (gateway_txn_id)",
    ],
  },
  {
    version: 21,
    name: "daily missions and the weekly tournament",
    statements: [
      // One row per mission a member claimed on a day: the unique key keeps a mission from paying twice.
      `CREATE TABLE IF NOT EXISTS member_missions (
        id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
        user_id INT NOT NULL,
        day_key CHAR(10) NOT NULL,
        mission_id VARCHAR(16) NOT NULL,
        points INT NOT NULL,
        created_at BIGINT NOT NULL,
        UNIQUE KEY member_missions_once (user_id, day_key, mission_id),
        KEY member_missions_created (created_at)
      ) ${T}`,
      // The tournament ranks a week of daily stats by member: read by day, never the whole table.
      "ALTER TABLE game_daily_stats ADD KEY IF NOT EXISTS game_daily_stats_day (day_key, user_id, bets)",
      // A week's places as staff settled them (the prizes as they were then), each paid or skipped once.
      `CREATE TABLE IF NOT EXISTS tournament_results (
        id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
        week_key CHAR(10) NOT NULL,
        place TINYINT NOT NULL,
        user_id INT NOT NULL,
        bets BIGINT NOT NULL,
        prize BIGINT NOT NULL,
        turnover_x INT NOT NULL,
        status ENUM('pending','paid','skipped') NOT NULL DEFAULT 'pending',
        note VARCHAR(255) NULL,
        settled_by INT NULL,
        decided_by INT NULL,
        decided_at BIGINT NULL,
        created_at BIGINT NOT NULL,
        UNIQUE KEY tournament_results_place (week_key, place),
        KEY tournament_results_status (status, week_key),
        KEY tournament_results_user (user_id)
      ) ${T}`,
    ],
  },
  {
    version: 22,
    name: "staff adjustments, deposits and withdrawals by time",
    statements: [
      // The overview lists the latest credit staff added or took by hand, and the adjustments report reads a
      // period of them: both by type and time, not a walk through every money movement.
      "ALTER TABLE transactions ADD KEY IF NOT EXISTS tx_type_time (type, created_at)",
      // The deposits and withdrawals lists read a period, newest first.
      "ALTER TABLE deposits ADD KEY IF NOT EXISTS deposits_created (created_at)",
      "ALTER TABLE withdrawals ADD KEY IF NOT EXISTS withdrawals_created (created_at)",
    ],
  },
  {
    version: 23,
    name: "promotions for members coming back",
    statements: [
      // A promotion only for members who haven't deposited in this many days (0: for everyone). The member's last
      // credited deposit is read by member (deposits by user and status), so no new index is needed.
      "ALTER TABLE promotions ADD COLUMN IF NOT EXISTS away_days INT NOT NULL DEFAULT 0",
    ],
  },
  {
    version: 24,
    name: "phone notifications",
    statements: [
      // Each device where a member turned notifications on (the member site writes these): the push service's
      // address for it and the keys to encrypt for it. ASCII, so the whole address fits in the unique key.
      `CREATE TABLE IF NOT EXISTS push_subscriptions (
        id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
        user_id INT NOT NULL,
        endpoint VARCHAR(700) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
        p256dh VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
        auth VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
        locale VARCHAR(5) NOT NULL DEFAULT 'th',
        user_agent VARCHAR(255) NULL,
        failures INT NOT NULL DEFAULT 0,
        created_at BIGINT NOT NULL,
        updated_at BIGINT NOT NULL,
        UNIQUE KEY push_subscriptions_endpoint (endpoint),
        KEY push_subscriptions_user (user_id)
      ) ${T}`,
      // A member's notification, queued with the money decision it tells of; the scheduler sends it.
      `CREATE TABLE IF NOT EXISTS push_outbox (
        id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
        user_id INT NOT NULL,
        kind VARCHAR(24) NOT NULL,
        dedupe VARCHAR(80) NOT NULL,
        vars VARCHAR(255) NOT NULL,
        status ENUM('pending','sent','failed') NOT NULL DEFAULT 'pending',
        attempts INT NOT NULL DEFAULT 0,
        next_at BIGINT NOT NULL,
        created_at BIGINT NOT NULL,
        sent_at BIGINT NULL,
        error VARCHAR(255) NULL,
        UNIQUE KEY push_outbox_dedupe (dedupe),
        KEY push_outbox_due (status, next_at)
      ) ${T}`,
      // What staff sent to everyone (or to members away a while), sent in batches by subscription id.
      `CREATE TABLE IF NOT EXISTS push_broadcasts (
        id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
        texts TEXT NOT NULL,
        link VARCHAR(64) NOT NULL,
        audience VARCHAR(20) NOT NULL,
        status ENUM('sending','done','cancelled') NOT NULL DEFAULT 'sending',
        cursor_id BIGINT NOT NULL DEFAULT 0,
        sent INT NOT NULL DEFAULT 0,
        failed INT NOT NULL DEFAULT 0,
        created_by INT NOT NULL,
        created_at BIGINT NOT NULL,
        finished_at BIGINT NULL,
        KEY push_broadcasts_status (status, id)
      ) ${T}`,
    ],
  },
  {
    version: 25,
    name: "when and by whom a member's details last changed",
    statements: [
      // Name, phone, bank account, status or password, changed by the member (by NULL) or by a staff member
      // (their employees.id): the member list and the member page show it.
      "ALTER TABLE users ADD COLUMN IF NOT EXISTS profile_updated_at BIGINT NULL",
      "ALTER TABLE users ADD COLUMN IF NOT EXISTS profile_updated_by INT NULL",
      // The member page reads that member's edits from the audit log: by target, newest first.
      "ALTER TABLE audit_log ADD KEY IF NOT EXISTS audit_log_target (target, created_at)",
    ],
  },
  {
    version: 26,
    name: "kickoff games",
    statements: [
      // Kickoff's providers as the member site's lobby shows them. Kickoff's own columns are rewritten by
      // every sync; staff's (category, sort, hidden, image) never are. gone_at: Kickoff stopped listing it.
      `CREATE TABLE IF NOT EXISTS kickoff_providers (
        lobby_id INT NOT NULL PRIMARY KEY,
        name VARCHAR(80) NOT NULL,
        type_code TINYINT NULL,
        kickoff_type VARCHAR(40) NOT NULL DEFAULT '',
        prefix VARCHAR(40) NULL,
        has_games TINYINT(1) NOT NULL DEFAULT 0,
        maintenance TINYINT(1) NOT NULL DEFAULT 0,
        kickoff_position INT NULL,
        category VARCHAR(10) NULL,
        sort INT NULL,
        hidden TINYINT(1) NOT NULL DEFAULT 0,
        image VARCHAR(500) NULL,
        game_count INT NOT NULL DEFAULT 0,
        gone_at BIGINT NULL,
        synced_at BIGINT NOT NULL,
        updated_at BIGINT NOT NULL
      ) ${T}`,
      // The games of providers Kickoff lists games for. search: lower-case letters and digits of the
      // name and the code, so "sugar rush" finds Pragmatic's "vs20sugarrushx".
      `CREATE TABLE IF NOT EXISTS kickoff_games (
        lobby_id INT NOT NULL,
        code VARCHAR(80) NOT NULL,
        name VARCHAR(160) NOT NULL,
        search VARCHAR(255) NOT NULL,
        image VARCHAR(500) NULL,
        kind VARCHAR(40) NULL,
        sort INT NOT NULL DEFAULT 0,
        synced_at BIGINT NOT NULL,
        PRIMARY KEY (lobby_id, code),
        KEY kickoff_games_sort (lobby_id, sort)
      ) ${T}`,
      // Kickoff's transfers carry no order id: a lost transfer is settled from the player's history, and
      // the history row it matched is kept so no other transfer can claim the same row.
      "ALTER TABLE game_transfers ADD COLUMN IF NOT EXISTS provider_ref VARCHAR(80) NULL",
      "ALTER TABLE game_transfers ADD UNIQUE KEY IF NOT EXISTS game_transfers_provider_ref (provider_ref)",
      // pussy888's cover list (migration 16): the lobby is Kickoff's providers now.
      "DROP TABLE IF EXISTS lobby_games",
    ],
  },
  {
    version: 27,
    name: "request numbers",
    statements: [
      // Deposits, withdrawals, wheel spins and reward redemptions each get a number of their own, a UUIDv7
      // made with the row (a gateway deposit's is the reference the gateway knows it by), where they went by
      // DP/WD/WH/RD and the row id. Their lines in the statement, Kickoff transfers, bank and point moves carry
      // it. NULL for rows from before until the back office starts (services/request-refs.ts numbers them),
      // so code from before keeps working against this schema while a deploy is under way.
      "ALTER TABLE deposits ADD COLUMN IF NOT EXISTS ref VARCHAR(36) NULL",
      "ALTER TABLE deposits ADD UNIQUE KEY IF NOT EXISTS deposits_ref (ref)",
      "ALTER TABLE withdrawals ADD COLUMN IF NOT EXISTS ref VARCHAR(36) NULL",
      "ALTER TABLE withdrawals ADD UNIQUE KEY IF NOT EXISTS withdrawals_ref (ref)",
      "ALTER TABLE wheel_spins ADD COLUMN IF NOT EXISTS ref VARCHAR(36) NULL",
      "ALTER TABLE wheel_spins ADD UNIQUE KEY IF NOT EXISTS wheel_spins_ref (ref)",
      "ALTER TABLE member_redemptions ADD COLUMN IF NOT EXISTS ref VARCHAR(36) NULL",
      "ALTER TABLE member_redemptions ADD UNIQUE KEY IF NOT EXISTS member_redemptions_ref (ref)",
      // A number is looked up (and an old name renamed) in every kind of move, not only the statement.
      "ALTER TABLE bank_account_moves ADD KEY IF NOT EXISTS bank_moves_ref (ref)",
      "ALTER TABLE point_moves ADD KEY IF NOT EXISTS point_moves_ref (ref)",
    ],
  },
  {
    // genz plays through AMB SuperAPI's seamless wallet instead of Kickoff: games take and pay the member's
    // main balance through callbacks to the member site, so there are no game accounts, no credit transfers
    // and no copied Kickoff catalog any more. The member site writes game_txns and game_moves (it has no
    // migrator of its own); this app syncs game_products and game_catalog and shows them all.
    version: 28,
    name: "amb seamless games",
    statements: [
      // Products the aggregator lets this agent offer. grp: the lobby tab it falls in by default (set at
      // every sync); category: staff's choice of tab, NULL for the default. logo and icon: media references.
      `CREATE TABLE IF NOT EXISTS game_products (
        product_id VARCHAR(40) NOT NULL PRIMARY KEY,
        name VARCHAR(80) NOT NULL,
        grp VARCHAR(10) NOT NULL,
        category VARCHAR(10) NULL,
        enabled TINYINT NOT NULL DEFAULT 1,
        available TINYINT NOT NULL DEFAULT 1,
        sort INT NOT NULL DEFAULT 1000,
        games INT NOT NULL DEFAULT 0,
        logo VARCHAR(500) NULL,
        icon VARCHAR(500) NULL,
        synced_at BIGINT NULL,
        KEY game_products_grp (grp, enabled, available, sort)
      ) ${T}`,
      // Each product's games, replaced on every catalog sync. search: lower-case letters and digits of the
      // name and the code, so "sugar rush" finds Pragmatic's "vs20sugarrushx".
      `CREATE TABLE IF NOT EXISTS game_catalog (
        id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
        product_id VARCHAR(40) NOT NULL,
        code VARCHAR(120) NOT NULL,
        name VARCHAR(160) NOT NULL,
        names TEXT NULL,
        type VARCHAR(30) NULL,
        img VARCHAR(500) NULL,
        rank_no INT NOT NULL DEFAULT 0,
        search VARCHAR(255) NOT NULL DEFAULT '',
        UNIQUE KEY game_code (product_id, code),
        KEY game_product (product_id, rank_no)
      ) ${T}`,
      // Every provider transaction (bet, settle, refund, tip, reward, fishing move) and its state.
      // bet/payout are what the provider reported; debited/credited are what really moved.
      `CREATE TABLE IF NOT EXISTS game_txns (
        id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
        user_id INT NOT NULL,
        product_id VARCHAR(40) NOT NULL,
        txn_id VARCHAR(120) NOT NULL,
        round_id VARCHAR(120) NULL,
        game_code VARCHAR(120) NULL,
        play_info VARCHAR(255) NULL,
        status VARCHAR(10) NOT NULL,
        kind VARCHAR(8) NOT NULL,
        bet BIGINT NOT NULL DEFAULT 0,
        debited BIGINT NOT NULL DEFAULT 0,
        payout BIGINT NOT NULL DEFAULT 0,
        credited BIGINT NOT NULL DEFAULT 0,
        created_at BIGINT NOT NULL,
        updated_at BIGINT NOT NULL,
        UNIQUE KEY game_txn (product_id, txn_id),
        KEY game_txn_round (product_id, user_id, round_id),
        KEY game_txn_user (user_id, id),
        KEY game_txn_created (created_at),
        KEY game_txn_updated (updated_at)
      ) ${T}`,
      // Every change a game made to a member's balance, in order, for reconciliation.
      // shortfall > 0: money a rollback or void should have taken back but the balance did not cover.
      `CREATE TABLE IF NOT EXISTS game_moves (
        id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
        user_id INT NOT NULL,
        product_id VARCHAR(40) NOT NULL,
        txn_id VARCHAR(120) NOT NULL,
        action VARCHAR(16) NOT NULL,
        amount BIGINT NOT NULL,
        shortfall BIGINT NOT NULL DEFAULT 0,
        balance_after BIGINT NOT NULL,
        request_id VARCHAR(80) NULL,
        created_at BIGINT NOT NULL,
        KEY game_moves_user (user_id, id),
        KEY game_moves_shortfall (shortfall, id),
        KEY game_moves_created (created_at),
        KEY game_moves_txn (txn_id)
      ) ${T}`,
      // Kickoff's catalog, players and credit transfers.
      "DROP TABLE IF EXISTS kickoff_games",
      "DROP TABLE IF EXISTS kickoff_providers",
      "DROP TABLE IF EXISTS game_transfers",
      "DROP TABLE IF EXISTS game_accounts",
      // The back office's own Kickoff player (a sealed password).
      "DELETE FROM settings WHERE `key` = 'kickoffCatalog'",
    ],
  },
  {
    version: 29,
    name: "switch automatic credit off per bank account",
    statements: [
      // 0: LINE notices are still read, but money waits for staff instead of being credited by itself.
      "ALTER TABLE bank_accounts ADD COLUMN IF NOT EXISTS auto_credit TINYINT NOT NULL DEFAULT 1",
    ],
  },
  {
    // The bet limit each provider's games open with (AMB logIn, domain/bet-limits.ts), set on the games
    // page. bet_limit: a live casino's limit group; bet_limit_custom: a sports product's amounts as JSON.
    // Both NULL: the provider's own limits. The member site reads them when a member opens a game, and
    // tolerates their absence while a deploy is under way.
    version: 30,
    name: "game bet limits",
    statements: [
      "ALTER TABLE game_products ADD COLUMN IF NOT EXISTS bet_limit INT NULL",
      "ALTER TABLE game_products ADD COLUMN IF NOT EXISTS bet_limit_custom VARCHAR(500) NULL",
    ],
  },
  {
    // Migration 29 again. The bet-limits branch numbered its migration 29 before the merge renumbered it 30, so
    // a database migrated from that branch recorded 29 as "game bet limits" and never got this column; the
    // automatic-credit switch then failed on it. A database that has the column is left as it is.
    version: 31,
    name: "automatic credit column, for databases that skipped 29",
    statements: ["ALTER TABLE bank_accounts ADD COLUMN IF NOT EXISTS auto_credit TINYINT NOT NULL DEFAULT 1"],
  },
  {
    // Which deposit account a member is given (domain/deposit-accounts.ts): the member groups it is shown to
    // (comma list; NULL: everyone), the Bangkok hours it is shown (minutes after midnight; NULL: all day),
    // and the most its deposits may add up to in a day (satang; NULL: no cap). All NULL: as before. The
    // member site reads them with SELECT *, so it keeps working before they exist.
    version: 32,
    name: "deposit account rules",
    statements: [
      "ALTER TABLE bank_accounts ADD COLUMN IF NOT EXISTS show_groups VARCHAR(40) NULL",
      "ALTER TABLE bank_accounts ADD COLUMN IF NOT EXISTS show_from SMALLINT NULL",
      "ALTER TABLE bank_accounts ADD COLUMN IF NOT EXISTS show_until SMALLINT NULL",
      "ALTER TABLE bank_accounts ADD COLUMN IF NOT EXISTS daily_cap BIGINT NULL",
    ],
  },
  {
    // Pussy888 and 918Kiss (transfer-games.ts): games with their own wallet, beside AMB's seamless ones.
    // A member has at most one account per product; the password is sealed (game-secret.ts) because the
    // member signs in to the game's app with it. Every move of credit in or out is a transfer_moves row,
    // written before the game is called, under an order id the game knows it by. What each member bet
    // and the house won per day (the games' reports) feeds game_daily_stats with AMB's figures.
    version: 33,
    name: "pussy888 and 918kiss",
    statements: [
      `CREATE TABLE IF NOT EXISTS transfer_accounts (
        user_id INT NOT NULL,
        product VARCHAR(12) NOT NULL,
        username VARCHAR(40) NOT NULL,
        password_enc VARCHAR(255) NULL,
        status ENUM('active','disabled') NOT NULL DEFAULT 'active',
        created_at BIGINT NOT NULL,
        updated_at BIGINT NOT NULL,
        PRIMARY KEY (user_id, product),
        UNIQUE KEY transfer_accounts_username (product, username),
        CONSTRAINT transfer_accounts_user_fk FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
      ) ${T}`,
      `CREATE TABLE IF NOT EXISTS transfer_moves (
        id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
        order_id VARCHAR(50) NOT NULL,
        product VARCHAR(12) NOT NULL,
        user_id INT NOT NULL,
        username VARCHAR(40) NOT NULL,
        amount BIGINT NOT NULL,
        reason VARCHAR(20) NOT NULL,
        status ENUM('pending','done','failed','unknown','returned') NOT NULL DEFAULT 'pending',
        code INT NULL,
        message VARCHAR(255) NULL,
        game_balance BIGINT NULL,
        ref VARCHAR(40) NULL,
        actor_id INT NULL,
        checks INT NOT NULL DEFAULT 0,
        created_at BIGINT NOT NULL,
        updated_at BIGINT NOT NULL,
        finished_at BIGINT NULL,
        UNIQUE KEY transfer_moves_order (order_id),
        KEY transfer_moves_user (user_id, id),
        KEY transfer_moves_status (status, updated_at),
        KEY transfer_moves_created (created_at)
      ) ${T}`,
      `CREATE TABLE IF NOT EXISTS transfer_game_days (
        day_key CHAR(10) NOT NULL,
        user_id INT NOT NULL,
        product VARCHAR(12) NOT NULL,
        bets BIGINT NOT NULL DEFAULT 0,
        house_win BIGINT NOT NULL DEFAULT 0,
        counted_bets BIGINT NOT NULL DEFAULT 0,
        synced_at BIGINT NOT NULL,
        PRIMARY KEY (day_key, user_id, product),
        KEY transfer_game_days_user (user_id, day_key)
      ) ${T}`,
    ],
  },
  {
    // Campaign links (/c/CODE on the member site): staff make one per advert, the member site counts its
    // clicks per day (Bangkok) and remembers it for 30 days, and a member who signs up after it is tagged
    // with it, so the campaigns page can follow sign-up, bank account, first and repeat deposit per advert.
    // member_games: the games a member opened last and the ones they marked as favourites (home page rows).
    version: 34,
    name: "campaign links and members' recent and favourite games",
    statements: [
      `CREATE TABLE IF NOT EXISTS campaigns (
        id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
        code VARCHAR(24) NOT NULL,
        name VARCHAR(80) NOT NULL,
        channel VARCHAR(16) NOT NULL,
        note VARCHAR(200) NULL,
        created_at BIGINT NOT NULL,
        created_by INT NULL,
        archived_at BIGINT NULL,
        UNIQUE KEY campaigns_code (code)
      ) ${T}`,
      `CREATE TABLE IF NOT EXISTS campaign_days (
        campaign_id INT NOT NULL,
        day_key CHAR(10) NOT NULL,
        clicks INT NOT NULL DEFAULT 0,
        PRIMARY KEY (campaign_id, day_key),
        CONSTRAINT campaign_days_campaign_fk FOREIGN KEY (campaign_id) REFERENCES campaigns (id) ON DELETE CASCADE
      ) ${T}`,
      "ALTER TABLE users ADD COLUMN IF NOT EXISTS campaign_id INT NULL",
      "ALTER TABLE users ADD KEY IF NOT EXISTS users_campaign (campaign_id, created_at)",
      `CREATE TABLE IF NOT EXISTS member_games (
        user_id INT NOT NULL,
        product_id VARCHAR(40) NOT NULL,
        game_code VARCHAR(120) NOT NULL,
        played_at BIGINT NULL,
        favorite_at BIGINT NULL,
        PRIMARY KEY (user_id, product_id, game_code),
        KEY member_games_played (user_id, played_at),
        KEY member_games_favorite (user_id, favorite_at),
        CONSTRAINT member_games_user_fk FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
      ) ${T}`,
    ],
  },
  {
    // A member's birthday ("YYYY-MM-DD", entered once on the member site, then only staff change it) and when it
    // was entered: a birthday promotion needs it entered 30 days before. A promotion may carry a time of day
    // (window_from / window_to, minutes of the day in Bangkok), the member's birthday (birthday: day, week or
    // month) or a deposit streak (streak_days in a row). member_welcome: the welcome missions' reward, paid once.
    version: 35,
    name: "birthdays, promotion conditions and the welcome missions",
    statements: [
      "ALTER TABLE users ADD COLUMN IF NOT EXISTS birth_date CHAR(10) NULL",
      "ALTER TABLE users ADD COLUMN IF NOT EXISTS birth_date_set_at BIGINT NULL",
      "ALTER TABLE promotions ADD COLUMN IF NOT EXISTS window_from SMALLINT NULL",
      "ALTER TABLE promotions ADD COLUMN IF NOT EXISTS window_to SMALLINT NULL",
      "ALTER TABLE promotions ADD COLUMN IF NOT EXISTS birthday VARCHAR(8) NULL",
      "ALTER TABLE promotions ADD COLUMN IF NOT EXISTS streak_days TINYINT NOT NULL DEFAULT 0",
      // A streak and the welcome missions read one member's credited deposits by day; a birthday or streak
      // promotion, that member's claims of it.
      "ALTER TABLE deposits ADD KEY IF NOT EXISTS deposits_user_status (user_id, status, created_at)",
      "ALTER TABLE promotion_claims ADD KEY IF NOT EXISTS promotion_claims_user (user_id, promotion_id, created_at)",
      `CREATE TABLE IF NOT EXISTS member_welcome (
        user_id INT NOT NULL PRIMARY KEY,
        reward BIGINT NOT NULL,
        claimed_at BIGINT NOT NULL,
        CONSTRAINT member_welcome_user_fk FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
      ) ${T}`,
    ],
  },
  {
    // The check window on a member's page (services/game-play.ts) reads one member's game transactions by when
    // they were placed: a member who plays a lot has far too many to sift by the member alone.
    version: 36,
    name: "game transactions by member and time",
    statements: ["ALTER TABLE game_txns ADD KEY IF NOT EXISTS game_txn_user_time (user_id, created_at)"],
  },
  {
    // abateleg (payments/abateleg.ts) signs its webhooks with a secret of its own, apart from the API keys:
    // kept sealed like them (payments/secret.ts, field "webhook_secret").
    version: 37,
    name: "payment gateway webhook secret",
    statements: ["ALTER TABLE payment_gateways ADD COLUMN IF NOT EXISTS webhook_secret TEXT NULL AFTER api_secret"],
  },
  {
    // Where members say they heard of the site (staff keep the list, members pick one when they sign up), who on the
    // staff signed a member up (NULL: the member did), and the deposit channels of a gateway with several accounts
    // (abateleg: ABA and Woori), each paying into a site bank account so its balance follows the money.
    version: 38,
    name: "sign-up sources, members signed up by staff, gateway channels",
    statements: [
      `CREATE TABLE IF NOT EXISTS signup_sources (
        id INT AUTO_INCREMENT PRIMARY KEY,
        name VARCHAR(60) NOT NULL,
        i18n TEXT NULL,
        sort INT NOT NULL DEFAULT 0,
        active TINYINT(1) NOT NULL DEFAULT 1,
        created_at BIGINT NOT NULL,
        updated_at BIGINT NOT NULL,
        archived_at BIGINT NULL,
        KEY signup_sources_list (archived_at, sort)
      ) ${T}`,
      `INSERT INTO signup_sources (name, i18n, sort, active, created_at, updated_at)
       SELECT * FROM (
         SELECT 'Facebook' AS name, NULL AS i18n, 1 AS sort, 1 AS active, ${Date.UTC(2026, 11, 24)} AS c, ${Date.UTC(2026, 11, 24)} AS u UNION ALL
         SELECT 'TikTok', NULL, 2, 1, ${Date.UTC(2026, 11, 24)}, ${Date.UTC(2026, 11, 24)} UNION ALL
         SELECT 'Telegram', NULL, 3, 1, ${Date.UTC(2026, 11, 24)}, ${Date.UTC(2026, 11, 24)} UNION ALL
         SELECT 'YouTube', NULL, 4, 1, ${Date.UTC(2026, 11, 24)}, ${Date.UTC(2026, 11, 24)} UNION ALL
         SELECT 'Google', NULL, 5, 1, ${Date.UTC(2026, 11, 24)}, ${Date.UTC(2026, 11, 24)} UNION ALL
         SELECT ${sqlText("เพื่อนแนะนำ")}, ${sqlText(JSON.stringify({ en: "A friend", km: "មិត្តភក្តិណែនាំ", lo: "ໝູ່ແນະນຳ", my: "သူငယ်ချင်း အကြံပြု" }))}, 6, 1, ${Date.UTC(2026, 11, 24)}, ${Date.UTC(2026, 11, 24)} UNION ALL
         SELECT ${sqlText("อื่นๆ")}, ${sqlText(JSON.stringify({ en: "Other", km: "ផ្សេងៗ", lo: "ອື່ນໆ", my: "အခြား" }))}, 7, 1, ${Date.UTC(2026, 11, 24)}, ${Date.UTC(2026, 11, 24)}
       ) seed WHERE NOT EXISTS (SELECT 1 FROM signup_sources)`,
      "ALTER TABLE users ADD COLUMN IF NOT EXISTS signup_source_id INT NULL",
      "ALTER TABLE users ADD KEY IF NOT EXISTS users_signup_source (signup_source_id, created_at)",
      "ALTER TABLE users ADD COLUMN IF NOT EXISTS created_by INT NULL",
      "ALTER TABLE payment_gateways ADD COLUMN IF NOT EXISTS channels TEXT NULL AFTER max_amount",
      "ALTER TABLE deposits ADD COLUMN IF NOT EXISTS gateway_channel VARCHAR(20) NULL AFTER gateway_id",
    ],
  },
  {
    // The credit guard (domain/credit-guard.ts). On the member: the condition they are under (promotion, cashback or
    // activity), what it came from and since when; and the credit waiting for them while they are ("เครดิตรอเติม":
    // deposits, prizes), with the turnover and the condition it brings along when they top it up. member_conditions
    // keeps every condition, how and when it ended. A deposit credited to held credit, and when it was topped up.
    // The ledger's wallet for held credit.
    version: 39,
    name: "the credit guard: conditions and held credit",
    statements: [
      "ALTER TABLE users ADD COLUMN IF NOT EXISTS condition_source VARCHAR(20) NULL",
      "ALTER TABLE users ADD COLUMN IF NOT EXISTS condition_note VARCHAR(120) NULL",
      "ALTER TABLE users ADD COLUMN IF NOT EXISTS condition_since BIGINT NULL",
      "ALTER TABLE users ADD COLUMN IF NOT EXISTS held_balance BIGINT NOT NULL DEFAULT 0",
      "ALTER TABLE users ADD COLUMN IF NOT EXISTS held_turnover BIGINT NOT NULL DEFAULT 0",
      "ALTER TABLE users ADD COLUMN IF NOT EXISTS held_source VARCHAR(20) NULL",
      "ALTER TABLE users ADD COLUMN IF NOT EXISTS held_note VARCHAR(120) NULL",
      `CREATE TABLE IF NOT EXISTS member_conditions (
        id BIGINT AUTO_INCREMENT PRIMARY KEY,
        user_id INT NOT NULL,
        source VARCHAR(20) NOT NULL,
        note VARCHAR(120) NULL,
        ref VARCHAR(40) NULL,
        started_at BIGINT NOT NULL,
        ended_at BIGINT NULL,
        ended_by VARCHAR(10) NULL,
        credit_left BIGINT NULL,
        turnover_cleared BIGINT NULL,
        actor_id INT NULL,
        KEY member_conditions_user (user_id, started_at),
        KEY member_conditions_open (ended_at, started_at),
        CONSTRAINT member_conditions_user_fk FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
      ) ${T}`,
      "ALTER TABLE deposits ADD COLUMN IF NOT EXISTS held_at BIGINT NULL",
      "ALTER TABLE deposits ADD COLUMN IF NOT EXISTS released_at BIGINT NULL",
      "ALTER TABLE transactions MODIFY COLUMN wallet ENUM('balance','cashback','affiliate','held') COLLATE utf8mb4_unicode_ci NOT NULL",
    ],
  },
  {
    // A provider whose games the last catalog sync could not read (services/game-sync.ts): what went wrong and
    // when. One AMB answered with an error is closed to members (available = 0) until a sync reads its games.
    version: 40,
    name: "game products: the last sync failure",
    statements: [
      "ALTER TABLE game_products ADD COLUMN IF NOT EXISTS sync_error VARCHAR(160) NULL",
      "ALTER TABLE game_products ADD COLUMN IF NOT EXISTS sync_failed_at BIGINT NULL",
    ],
  },
  {
    // A QR deposit's three amounts: what the member typed (shown only, never counted), what the QR asked them to
    // pay (a gateway keeps open amounts unique by a few cents), and `amount`, what is credited: what arrived.
    version: 41,
    name: "deposits: the amount typed and the amount the QR asked",
    statements: [
      "ALTER TABLE deposits ADD COLUMN IF NOT EXISTS requested_amount BIGINT NULL AFTER amount",
      "ALTER TABLE deposits ADD COLUMN IF NOT EXISTS pay_amount BIGINT NULL AFTER requested_amount",
    ],
  },
  {
    // Withdrawal caps (อั้นถอน, domain/credit-guard.ts): the multiple a promotion or coupon sets (0: none; cashback's
    // and referral earnings' are settings), the cap in stored units kept with the condition a bonus starts (and in its
    // history), and the credit a withdrawal cut off above the cap.
    version: 42,
    name: "withdrawal caps",
    statements: [
      "ALTER TABLE promotions ADD COLUMN IF NOT EXISTS withdraw_cap_x INT NOT NULL DEFAULT 0",
      "ALTER TABLE vouchers ADD COLUMN IF NOT EXISTS withdraw_cap_x INT NOT NULL DEFAULT 0",
      "ALTER TABLE users ADD COLUMN IF NOT EXISTS condition_cap BIGINT NULL",
      "ALTER TABLE member_conditions ADD COLUMN IF NOT EXISTS cap BIGINT NULL",
      "ALTER TABLE withdrawals ADD COLUMN IF NOT EXISTS cap_cut BIGINT NULL",
    ],
  },
  {
    // A deposit staff credited by hand (the member page's "ฝาก (พร้อมโปร)", services/finance staffDeposit): what they
    // typed with it, the bank's reference, shown on the deposits list.
    version: 43,
    name: "deposits staff credited by hand: their note",
    statements: ["ALTER TABLE deposits ADD COLUMN IF NOT EXISTS staff_note VARCHAR(120) NULL"],
  },
  {
    // A promotion's fixed most a member may withdraw under it (stored units; 0: none; the tighter of it and the
    // multiple applies, domain/promo-bonus promoCap), and whether it goes only with a member's first deposit.
    version: 44,
    name: "promotions: a fixed withdrawal most, first deposit only",
    statements: [
      "ALTER TABLE promotions ADD COLUMN IF NOT EXISTS withdraw_cap_max BIGINT NOT NULL DEFAULT 0",
      "ALTER TABLE promotions ADD COLUMN IF NOT EXISTS first_deposit_only TINYINT NOT NULL DEFAULT 0",
    ],
  },
  {
    // A promotion's most deposit (stored units; 0: none): with it the same as the minimum, the promotion takes that
    // amount only (a "ฝาก $2 รับ $3"; domain/promo-bonus promoAmountProblem).
    version: 45,
    name: "promotions: a most deposit",
    statements: ["ALTER TABLE promotions ADD COLUMN IF NOT EXISTS max_deposit BIGINT NOT NULL DEFAULT 0"],
  },
  {
    // A deposit made from a staff top-up ("เพิ่ม") given its promotion late (services/finance lateTopUpBonus): the
    // top-up's money record (transactions.id) it took the place of. Unique: a top-up turns into one deposit at most.
    version: 46,
    name: "deposits: the staff top-up a late promotion turned into a deposit",
    statements: [
      "ALTER TABLE deposits ADD COLUMN IF NOT EXISTS topup_tx BIGINT NULL",
      "ALTER TABLE deposits ADD UNIQUE KEY IF NOT EXISTS deposits_topup_tx (topup_tx)",
    ],
  },
];

/** Every table this app creates, children first (tests truncate and drop in this order). */
export const APP_TABLES = [
  "member_conditions",
  "signup_sources",
  "member_welcome",
  "member_games",
  "campaign_days",
  "campaigns",
  "transfer_moves",
  "transfer_game_days",
  "transfer_accounts",
  "game_moves",
  "game_txns",
  "game_catalog",
  "game_products",
  "push_broadcasts",
  "push_outbox",
  "push_subscriptions",
  "tournament_results",
  "member_missions",
  "telegram_outbox",
  "bank_notices",
  "payment_events",
  "payment_gateways",
  "member_levels",
  "member_redemptions",
  "member_checkins",
  "game_daily_stats",
  "cashback_weekly",
  "line_messages",
  "line_contacts",
  "line_session",
  "line_connection",
  "employee_auth_log",
  "employee_login_attempts",
  "employee_login_challenges",
  "employee_session_ends",
  "employee_sessions",
  "employees",
  "employee_roles",
  "schema_migrations_admin",
] as const;
