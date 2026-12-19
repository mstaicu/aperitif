CREATE TABLE principals (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

    created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE accounts (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

    name text NOT NULL CHECK (name <> ''),

    created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE account_roles (
    id text PRIMARY KEY
);

CREATE TABLE account_memberships (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

    account_id uuid NOT NULL REFERENCES accounts(id),
    principal_id uuid NOT NULL REFERENCES principals(id),

    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),

    version bigint NOT NULL DEFAULT 1
        CHECK (version BETWEEN 1 AND 9007199254740991),

    UNIQUE (account_id, principal_id)
);

CREATE TABLE account_membership_roles (
    membership_id uuid NOT NULL
        REFERENCES account_memberships(id)
        ON DELETE CASCADE,

    role_id text NOT NULL
        REFERENCES account_roles(id),

    PRIMARY KEY (membership_id, role_id)
);

CREATE TABLE passkey_credentials (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

    webauthn_credential_id text NOT NULL UNIQUE,

    principal_id uuid NOT NULL
        REFERENCES principals(id)
        ON DELETE CASCADE,

    public_key bytea NOT NULL,

    sign_count bigint NOT NULL DEFAULT 0
        CHECK (sign_count BETWEEN 0 AND 4294967295),

    created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE passkey_challenges (
    challenge text PRIMARY KEY,

    -- Registration reserves a new principal ID. Sign-in discovers the principal.
    principal_id uuid,

    expires_at timestamptz NOT NULL
        DEFAULT now() + INTERVAL '2 minutes'
);

CREATE TABLE sessions (
    token_hash bytea PRIMARY KEY,

    credential_id uuid NOT NULL REFERENCES passkey_credentials(id),

    expires_at timestamptz NOT NULL
        DEFAULT statement_timestamp() + INTERVAL '1 hour'
);

CREATE TABLE outbox_messages (
    id uuid PRIMARY KEY,

    subject text NOT NULL
        CHECK (subject <> ''),

    payload jsonb NOT NULL,

    headers jsonb NOT NULL DEFAULT '{}'
        CHECK (jsonb_typeof(headers) = 'object')
);
