-- ============================================================
-- RAUL OTIMIZAÇÃO — SCHEMA DO BANCO DE DADOS DE PRODUÇÃO v7.3.0
-- Compatível com PostgreSQL, MySQL 8.0+ e SQLite
-- ============================================================

-- 1. TABELA DE USUÁRIOS
CREATE TABLE IF NOT EXISTS users (
    id VARCHAR(64) PRIMARY KEY,
    username VARCHAR(100) NOT NULL,
    email VARCHAR(255) NULL,
    avatar_url VARCHAR(500) NULL,
    plan VARCHAR(20) NOT NULL DEFAULT 'FREE', -- 'FREE' ou 'VIP'
    vip_granted_at TIMESTAMP NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 2. VINCULAÇÃO DE CONTAS DISCORD
CREATE TABLE IF NOT EXISTS discord_accounts (
    discord_id VARCHAR(64) PRIMARY KEY,
    user_id VARCHAR(64) NOT NULL,
    username VARCHAR(100) NOT NULL,
    discriminator VARCHAR(10) NULL,
    global_name VARCHAR(100) NULL,
    avatar VARCHAR(255) NULL,
    access_token TEXT NULL,
    refresh_token TEXT NULL,
    expires_at TIMESTAMP NULL,
    linked_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

-- 3. SESSÕES DE DISPOSITIVOS E SSO (DEVICE AUTHORIZATIONS)
CREATE TABLE IF NOT EXISTS device_authorizations (
    code VARCHAR(16) PRIMARY KEY,            -- Código de 6 a 8 dígitos para pareamento
    user_id VARCHAR(64) NULL,                 -- Preenchido após autorização no site
    device_name VARCHAR(100) NULL,            -- Hostname do PC do usuário
    machine_guid VARCHAR(128) NULL,           -- MachineGuid do Windows (hash)
    status VARCHAR(20) NOT NULL DEFAULT 'PENDING', -- 'PENDING', 'AUTHORIZED', 'EXPIRED', 'USED'
    session_token VARCHAR(255) NULL,          -- Token de sessão emitido após pareamento
    expires_at TIMESTAMP NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
);

-- 4. SESSÕES ATIVAS DE USUÁRIOS
CREATE TABLE IF NOT EXISTS user_sessions (
    token VARCHAR(255) PRIMARY KEY,
    user_id VARCHAR(64) NOT NULL,
    device_id VARCHAR(128) NOT NULL,
    ip_address VARCHAR(45) NULL,
    user_agent VARCHAR(255) NULL,
    is_revoked BOOLEAN NOT NULL DEFAULT FALSE,
    expires_at TIMESTAMP NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

-- 5. TRANSAÇÕES E COMPRAS VIP (GATEWAY-AGNOSTIC)
CREATE TABLE IF NOT EXISTS purchases (
    id VARCHAR(128) PRIMARY KEY,              -- ID da transação no Gateway (Idempotência)
    user_id VARCHAR(64) NOT NULL,
    gateway_name VARCHAR(50) NOT NULL,        -- 'asaas', 'stripe', 'mercadopago', etc.
    amount_cents INTEGER NOT NULL,            -- Valor em centavos
    currency VARCHAR(10) NOT NULL DEFAULT 'BRL',
    status VARCHAR(30) NOT NULL,              -- 'PENDING', 'COMPLETED', 'REFUNDED', 'CHARGEBACK', 'FAILED'
    payment_method VARCHAR(30) NULL,          -- 'pix', 'credit_card', 'boleto'
    raw_payload TEXT NULL,                    -- Cópia do webhook para auditoria
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

-- 6. DESBLOQUEIOS COMUNITÁRIOS SUPREMACY
CREATE TABLE IF NOT EXISTS supremacy_feedbacks (
    id VARCHAR(64) PRIMARY KEY,
    user_id VARCHAR(64) NOT NULL,
    discord_id VARCHAR(64) NOT NULL,
    guild_id VARCHAR(64) NOT NULL,
    channel_id VARCHAR(64) NOT NULL,
    message_id VARCHAR(64) NOT NULL UNIQUE,   -- Previne reuso da mesma mensagem
    feedback_text TEXT NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'APPROVED', -- 'APPROVED', 'REJECTED', 'PENDING'
    verified_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

-- 7. TABELA DE ENTITLEMENTS CONCEDIDOS
CREATE TABLE IF NOT EXISTS user_entitlements (
    id VARCHAR(64) PRIMARY KEY,
    user_id VARCHAR(64) NOT NULL,
    entitlement_key VARCHAR(100) NOT NULL,
    source VARCHAR(50) NOT NULL,              -- 'PLAN_VIP', 'COMMUNITY_SUPREMACY', 'SYSTEM_FREE'
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    granted_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    revoked_at TIMESTAMP NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    UNIQUE (user_id, entitlement_key)
);

-- 8. LOGS DE AUDITORIA E SEGURANÇA
CREATE TABLE IF NOT EXISTS audit_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    event_type VARCHAR(50) NOT NULL,          -- 'LOGIN', 'PURCHASE_COMPLETED', 'VIP_REVOKED', 'FEEDBACK_VERIFIED'
    user_id VARCHAR(64) NULL,
    ip_address VARCHAR(45) NULL,
    details TEXT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- ÍNDICES DE PERFORMANCE E IDEMPOTÊNCIA
CREATE INDEX IF NOT EXISTS idx_discord_user ON discord_accounts(user_id);
CREATE INDEX IF NOT EXISTS idx_device_auth_status ON device_authorizations(status, expires_at);
CREATE INDEX IF NOT EXISTS idx_purchases_status ON purchases(status);
CREATE INDEX IF NOT EXISTS idx_entitlements_active ON user_entitlements(user_id, is_active);
