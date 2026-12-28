// ============================================================
// RAUL OTIMIZAÇÃO — SISTEMA CENTRAL DE ENTITLEMENTS (FAIL-CLOSED + ED25519)
// entitlements.cjs
//
// Segurança:
// - Verificação assimétrica Ed25519 (apenas chave pública no cliente; chave privada só no backend)
// - Fail-closed para _sig ausente/inválido, TTL expirado (>7 dias) e chaves desconhecidas
// - Cache vinculado à sessão segura, ao usuário e ao dispositivo ativos
// - Sem canal IPC para o renderer alterar plano local (entitlements:set-plan removido)
// ============================================================

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { getPublicKeyPem } = require("./_entitlementsKey.cjs");

let communityModule = null;
try {
  communityModule = require("./communityUnlock.cjs");
} catch (_) {}

function checkSupremacyLocalUnlock(app) {
  if (communityModule && typeof communityModule.isCommunityUnlocked === "function") {
    return communityModule.isCommunityUnlocked(app);
  }
  return false;
}

const ENTITLEMENT_CATALOG = {
  "dashboard.basic_indicators": { name: "Indicadores Básicos de Telemetria", category: "dashboard", isVip: false },
  "dashboard.advanced_history": { name: "Histórico Avançado de Desempenho", category: "dashboard", isVip: true, benefit: "Gráficos de telemetria acumulada e evolução de métricas." },
  "dashboard.comparative_reports": { name: "Relatórios Comparativos do Sistema", category: "dashboard", isVip: true, benefit: "Comparativos antes/depois de cada ciclo de otimização." },

  "tweaks.basic_safe": { name: "Tweaks Básicos e Seguros", category: "tweaks", isVip: false },
  "tweaks.compatibility_diag": { name: "Diagnóstico de Compatibilidade", category: "tweaks", isVip: false },
  "tweaks.advanced_profiles": { name: "Perfis Avançados de Tweaks", category: "tweaks", isVip: true, benefit: "Ajustes de alta precisão para GPU e scheduler do Windows." },
  "tweaks.batch_apply": { name: "Aplicação em Lote de Tweaks", category: "tweaks", isVip: true, benefit: "Ativação com 1 clique de conjuntos completos de otimizações." },
  "tweaks.detailed_history": { name: "Histórico Detalhado de Aplicações", category: "tweaks", isVip: true, benefit: "Auditoria de todas as alterações feitas no registro." },

  "apps.basic_view": { name: "Visualização Básica de Aplicativos", category: "apps", isVip: false },
  "apps.startup_query": { name: "Consulta da Inicialização do Windows", category: "apps", isVip: false },
  "apps.advanced_management": { name: "Gerenciamento Avançado de Inicialização", category: "apps", isVip: true, benefit: "Desativação seletiva com proteção contra travamentos." },
  "apps.startup_profiles": { name: "Perfis Customizados de Inicialização", category: "apps", isVip: true, benefit: "Perfis Gamer e Trabalho para alternância rápida." },

  "gaming.basic_view": { name: "Visualização de Jogos e Recomendações", category: "gaming", isVip: false },
  "gaming.advanced_profiles": { name: "Aplicação de Perfis Competitivos", category: "gaming", isVip: true, benefit: "Configurações profissionais para CS2, Valorant, Apex e mais." },
  "gaming.custom_tuning": { name: "Personalização Avançada de Jogos", category: "gaming", isVip: true, benefit: "Ajuste individual de afinidade de CPU e prioridade de processo." },

  "community.memory_ram": { name: "Gerenciamento de Memória RAM", category: "memory", isCommunity: true, benefit: "Esvaziamento de Standby List e ajuste de compactação de kernel." },
  "memory.standby_purge": { name: "Limpeza de Standby List", category: "memory", isVip: false, benefit: "Liberação sob demanda da Standby List do Windows." },
  "memory.compression": { name: "Compactação de Memória", category: "memory", isVip: false, benefit: "Ajuste do MMAgent MemoryCompression." },
  "memory.advanced_tuning": { name: "Recursos Avançados de Memória", category: "memory", isVip: true, benefit: "Automação contínua de liberação de cache de memória." },

  "network.basic_diagnostics": { name: "Diagnósticos Essenciais e Ping", category: "network", isVip: false },
  "network.adapter_identification": { name: "Identificação do Adaptador de Rede", category: "network", isVip: false },
  "network.flush_dns": { name: "Limpeza de Cache DNS do Windows", category: "network", isVip: false },
  "network.restore_dhcp_dns": { name: "Restauração de DNS Automático (DHCP)", category: "network", isVip: false },
  "network.manual_dns_apply": { name: "Aplicação Manual do DNS Escolhido", category: "network", isVip: false },
  "network.basic_traceroute": { name: "Mapeamento Básico de Saltos da Rota", category: "network", isVip: false },
  "network.dns_advanced_benchmark": { name: "Benchmark Comparativo DNS", category: "network", isVip: false, benefit: "Identifica com precisão qual servidor DNS responde mais rápido." },
  "network.dns_provider_ranking": { name: "Ranking Completo de Provedores DNS", category: "network", isVip: false, benefit: "Classificação em tempo real dos maiores servidores mundiais." },
  "network.dns_advanced_history": { name: "Histórico e Relatórios DNS", category: "network", isVip: false, benefit: "Acompanhamento cronológico de medições de latência DNS." },
  "network.mtu_advanced": { name: "Diagnóstico Avançado de MTU", category: "network", isVip: false, benefit: "Elimina fragmentação de pacotes em roteadores intermediários." },
  "network.bufferbloat_advanced": { name: "Diagnóstico de Bufferbloat sob Carga", category: "network", isVip: false, benefit: "Evita aumentos repentinos de ping sob estresse de tráfego." },
  "network.multi_path_benchmark": { name: "Benchmark Comparativo de Rotas", category: "network", isVip: false, benefit: "Mede latência, jitter e perda comparando destino e referência." },
  "network.route_comparison": { name: "Comparação Avançada de Rotas", category: "network", isVip: false, benefit: "Comprova visualmente a estabilidade de jitter e ganho de latência." },
  "network.advanced_game_profiles": { name: "Catálogo Avançado de Perfis por Jogo", category: "network", isVip: false, benefit: "Mede a latência exata do datacenter da partida com socket ativo." },
  "network.smart_routing": { name: "Seleção Inteligente de Rotas", category: "network", isVip: false, benefit: "Prioriza dinamicamente caminhos com menor jitter durante o jogo." },
  "network.relay_connection": { name: "Conexão aos Relays Privados Raul", category: "network", isVip: true, inHomologation: true, benefit: "Túneis dedicados com fibra direta (em implantação)." },
  "network.relay_monitoring": { name: "Monitoramento Ativo de Relays", category: "network", isVip: true, inHomologation: true, benefit: "Telemetria contínua de latência dos relays (em implantação)." },

  "community.hardware_bios": { name: "Diagnóstico Hardware e BIOS", category: "hardware", isCommunity: true, benefit: "Detecção universal de placa-mãe, versão de BIOS e perfis XMP." },
  "hardware.bios_diagnostics": { name: "Diagnóstico Hardware e BIOS", category: "hardware", isVip: false, benefit: "Detecção universal de placa-mãe, versão de BIOS e perfis XMP." },
  "hardware.advanced_reports": { name: "Relatórios Técnicos Aprofundados", category: "hardware", isVip: true, benefit: "Exportação de relatórios completos de sensores e barramentos." },

  "disk.basic_health": { name: "Saúde Básica e Armazenamento", category: "disk", isVip: false },
  "disk.advanced_maintenance": { name: "Manutenção Avançada de SSD/TRIM", category: "disk", isVip: true, benefit: "Otimização profunda de leitura/escrita e integridade SMART." },

  "drivers.basic_info": { name: "Identificação de GPU e Versão de Driver", category: "drivers", isVip: false },
  "drivers.advanced_management": { name: "Gerenciamento Avançado de Drivers", category: "drivers", isVip: true, benefit: "Instalação limpa e gerenciamento de perfis de vídeo." },

  "cleanup.basic_scan": { name: "Varredura Básica de Temporários", category: "cleanup", isVip: false },
  "cleanup.basic_clean": { name: "Limpeza Segura de Arquivos Temporários", category: "cleanup", isVip: false },
  "cleanup.deep_scan": { name: "Varredura Profunda de Sistema", category: "cleanup", isVip: true, benefit: "Detecção de caches ocultos, relatórios de erro e dumps antigos." },
  "cleanup.advanced_clean": { name: "Limpeza Avançada de Caches de Jogos", category: "cleanup", isVip: true, benefit: "Limpeza de shader caches de DirectX, Vulkan e launchers." },
  "cleanup.scheduled": { name: "Agendamento Automático de Limpeza", category: "cleanup", isVip: true, benefit: "Rotina automática em segundo plano sem intervenção manual." },
  "cleanup.app_residue": { name: "Resíduos e Rastros de Aplicativos", category: "cleanup", isVip: true, benefit: "Remoção de sobras em AppData e pastas temporárias de programas." },
  "cleanup.custom_profiles": { name: "Perfis Personalizados de Limpeza", category: "cleanup", isVip: true, benefit: "Criação de regras sob medida para limpeza seletiva." },
  "cleanup.space_history": { name: "Histórico de Espaço Liberado", category: "cleanup", isVip: true, benefit: "Acompanhamento do total de gigabytes liberados ao longo do tempo." },

  "debloater.basic_scan": { name: "Varredura de Componentes Instalados", category: "debloater", isVip: false },
  "debloater.advanced_removal": { name: "Remoção Seletiva Avançada", category: "debloater", isVip: true, benefit: "Desinstalação de bloatwares nativos com proteção de integridade." },
  "debloater.custom_profiles": { name: "Perfis Customizados de Debloat", category: "debloater", isVip: true, benefit: "Perfis Gamer e Leve para limpeza seletiva de apps UWP." },

  "uninstaller.basic": { name: "Desinstalação Padrão de Programas", category: "uninstaller", isVip: false },
  "uninstaller.leftover_cleanup": { name: "Limpeza Profunda de Resíduos", category: "uninstaller", isVip: true, benefit: "Remove sobras de pastas no AppData e chaves órfãs do registro." },

  "services.basic_view": { name: "Consulta de Serviços e Status", category: "services", isVip: false },
  "services.advanced_profiles": { name: "Perfis Otimizados de Serviços", category: "services", isVip: true, benefit: "Perfis Gamer, Produtividade e Seguro com 1 clique." },
  "services.batch_management": { name: "Gerenciamento em Lote de Serviços", category: "services", isVip: true, benefit: "Ajuste seguro de dezenas de serviços simultaneamente." },

  "repair.basic_diagnostics": { name: "Diagnóstico SFC e Saúde DISM", category: "repair", isVip: false },
  "repair.advanced_automations": { name: "Automação de Reparo do Armazenamento de Componentes", category: "repair", isVip: true, benefit: "Restauração avançada da integridade de imagens do Windows." },
  "repair.component_cleanup": { name: "Limpeza do Repositório WinSxS", category: "repair", isVip: true, benefit: "Liberação de gigabytes no repositório de componentes do Windows." },

  "updater.basic_check": { name: "Verificação de Atualizações via Winget", category: "updater", isVip: false },
  "updater.batch_update": { name: "Atualização em Lote com 1 Clique", category: "updater", isVip: true, benefit: "Atualização silenciosa e simultânea de todos os softwares instalados." },

  "components.basic_query": { name: "Consulta de Runtimes e Componentes", category: "components", isVip: false },
  "components.advanced_management": { name: "Instalação Automática de Pacotes Essenciais", category: "components", isVip: true, benefit: "Download e instalação de Visual C++ AIO e DirectX End-User." },

  "registry.basic_scan": { name: "Varredura Básica de Registro", category: "registry", isVip: false },
  "registry.backup": { name: "Backup e Ponto de Restauração", category: "registry", isVip: false },
  "registry.advanced_tweaks": { name: "Ajustes Avançados de Latência de Registro", category: "registry", isVip: true, benefit: "Otimizações de DPC latency, timers de sistema e buffer de teclado." },
  "registry.custom_profiles": { name: "Perfis Customizados de Registro", category: "registry", isVip: true, benefit: "Exportação e importação de perfis personalizados de tuning." },

  "benchmark.basic": { name: "Benchmark Básico de Framerate", category: "benchmark", isVip: false },
  "benchmark.history": { name: "Histórico Comparativo de Benchmarks", category: "benchmark", isVip: true, benefit: "Comparação de 1% low e frametime entre sessões de jogo." },
  "benchmark.comparisons": { name: "Comparações Avançadas e Exportação", category: "benchmark", isVip: true, benefit: "Geração de relatórios em CSV e gráficos de dispersão." },

  "obs.light_setup": { name: "OBS leve já configurado", category: "obs", isVip: true, benefit: "Download do OBS oficial já configurado para a placa de vídeo e o monitor do PC." },
};

function getBaseUserDataDir(app) {
  try {
    return app ? app.getPath("userData") : path.join(process.env.APPDATA || ".", "painel-otimizador-windows");
  } catch (_) {
    return path.join(process.env.APPDATA || ".", "painel-otimizador-windows");
  }
}

function getEntitlementsFilePath(app) {
  return path.join(getBaseUserDataDir(app), "user-entitlements.json");
}

const ENTITLEMENT_PAYLOAD_FIELDS = ["hasCommunityFeedback", "plan", "updatedAt", "userId"];
const ENTITLEMENT_RECORD_FIELDS = [...ENTITLEMENT_PAYLOAD_FIELDS, "_sig"];

function hasExactFields(data, expectedFields) {
  if (!data || typeof data !== "object" || Array.isArray(data)) return false;
  const actualFields = Object.keys(data).sort();
  const sortedExpected = [...expectedFields].sort();
  return actualFields.length === sortedExpected.length && actualFields.every((field, index) => field === sortedExpected[index]);
}

function isValidEntitlementPayload(data, includeSignature = false) {
  if (!hasExactFields(data, includeSignature ? ENTITLEMENT_RECORD_FIELDS : ENTITLEMENT_PAYLOAD_FIELDS)) return false;
  if (typeof data.userId !== "string" || !data.userId.trim()) return false;
  if (data.plan !== "FREE" && data.plan !== "VIP") return false;
  if (typeof data.hasCommunityFeedback !== "boolean" || typeof data.updatedAt !== "string" || !data.updatedAt) return false;
  return !includeSignature || (typeof data._sig === "string" && data._sig.length > 0);
}

function canonicalizeEntitlementPayload(data) {
  if (!isValidEntitlementPayload(data, Object.hasOwn(data || {}, "_sig"))) {
    throw new TypeError("Payload de entitlement fora do schema permitido.");
  }
  return JSON.stringify({
    userId: data.userId,
    plan: data.plan,
    hasCommunityFeedback: data.hasCommunityFeedback,
    updatedAt: data.updatedAt,
  });
}

function isValidEntitlementTimestamp(updatedAt) {
  const updatedMs = new Date(updatedAt || 0).getTime();
  const ageMs = Date.now() - updatedMs;
  const maxOfflineMs = 7 * 24 * 60 * 60 * 1000;
  return Number.isFinite(updatedMs) && updatedMs > 0 && ageMs >= -60_000 && ageMs <= maxOfflineMs;
}

function verifyPayloadSignature(payloadWithSig, customPublicKeyPem = null, app = null) {
  if (!isValidEntitlementPayload(payloadWithSig, true)) {
    return false;
  }
  try {
    const publicKeyPem = customPublicKeyPem || getPublicKeyPem(app);
    const canonical = canonicalizeEntitlementPayload(payloadWithSig);
    return crypto.verify(
      null,
      Buffer.from(canonical, "utf8"),
      publicKeyPem,
      Buffer.from(payloadWithSig._sig, "base64")
    );
  } catch (_) {
    return false;
  }
}

function getEntitlementBundleDigest(signedBundle) {
  try {
    const canonical = canonicalizeEntitlementPayload(signedBundle);
    return crypto.createHash("sha256").update(canonical, "utf8").update(".").update(signedBundle._sig, "utf8").digest("hex");
  } catch (_) {
    return null;
  }
}

function getActiveEntitlementContext(app) {
  try {
    const authMod = require("./authDesktop.cjs");
    if (typeof authMod.readSecureSession !== "function" || typeof authMod.getMachineHWID !== "function") return null;
    const session = authMod.readSecureSession(app);
    const userId = session?.user?.id;
    const deviceId = authMod.getMachineHWID();
    if (!session?.sessionToken || typeof userId !== "string" || !userId || typeof deviceId !== "string" || !/^[a-f0-9]{64}$/.test(deviceId)) return null;
    return { authMod, session, userId, deviceId };
  } catch (_) {
    return null;
  }
}

function isBoundToActiveSession(signedBundle, app) {
  const context = getActiveEntitlementContext(app);
  const binding = context?.session?.entitlementBinding;
  const digest = getEntitlementBundleDigest(signedBundle);
  return Boolean(
    context &&
      digest &&
      signedBundle.userId === context.userId &&
      binding?.userId === context.userId &&
      binding?.deviceId === context.deviceId &&
      binding?.bundleDigest === digest
  );
}

function bindToActiveSession(signedBundle, app) {
  const context = getActiveEntitlementContext(app);
  const digest = getEntitlementBundleDigest(signedBundle);
  if (!context || !digest || signedBundle.userId !== context.userId || typeof context.authMod.saveSecureSession !== "function") {
    return false;
  }
  context.authMod.saveSecureSession(app, {
    ...context.session,
    entitlementBinding: {
      userId: context.userId,
      deviceId: context.deviceId,
      bundleDigest: digest,
    },
  });
  return isBoundToActiveSession(signedBundle, app);
}

function clearActiveSessionBinding(app) {
  const context = getActiveEntitlementContext(app);
  if (!context || !context.session.entitlementBinding || typeof context.authMod.saveSecureSession !== "function") return;
  const { entitlementBinding: _discarded, ...sessionWithoutBinding } = context.session;
  context.authMod.saveSecureSession(app, sessionWithoutBinding);
}

function readSignedCommunityFlag(app, customPublicKeyPem = null) {
  const filePath = getEntitlementsFilePath(app);
  try {
    if (!fs.existsSync(filePath)) return false;
    const parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
    if (!parsed || typeof parsed !== "object") return false;
    if (!verifyPayloadSignature(parsed, customPublicKeyPem, app) || !isBoundToActiveSession(parsed, app)) return false;
    if (!isValidEntitlementTimestamp(parsed.updatedAt)) {
      return false;
    }
    return Boolean(parsed.hasCommunityFeedback);
  } catch (_) {
    return false;
  }
}

function getStoredEntitlements(app, customPublicKeyPem = null) {
  const filePath = getEntitlementsFilePath(app);
  let plan = "FREE";
  let hasCommunityFeedback = false;

  try {
    if (fs.existsSync(filePath)) {
      const parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
      if (parsed && typeof parsed === "object") {
        // FAIL-CLOSED: exige assinatura, validade curta e vínculo com a sessão/dispositivo ativos.
        const sigValid = verifyPayloadSignature(parsed, customPublicKeyPem, app);
        const ttlValid = isValidEntitlementTimestamp(parsed.updatedAt);
        const bindingValid = isBoundToActiveSession(parsed, app);

        if (sigValid && ttlValid && bindingValid) {
          plan = String(parsed.plan || "FREE").toUpperCase() === "VIP" ? "VIP" : "FREE";
          hasCommunityFeedback = Boolean(parsed.hasCommunityFeedback);
        } else {
          plan = "FREE";
          hasCommunityFeedback = false;
        }
      }
    }
  } catch (err) {
    console.warn("[Entitlements] Falha ao ler user-entitlements.json:", err?.message || err);
    plan = "FREE";
    hasCommunityFeedback = false;
  }

  const supremacyHardwareUnlocked = checkSupremacyLocalUnlock(app);
  const supremacyActive = supremacyHardwareUnlocked || hasCommunityFeedback;

  return {
    plan,
    isVip: plan === "VIP",
    hasCommunityFeedback,
    supremacyActive,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Persiste APENAS um bundle já assinado pelo backend com Ed25519 (ou reseta para FREE quando sem assinatura).
 */
function saveVerifiedEntitlements(signedBundle, app, customPublicKeyPem = null) {
  const filePath = getEntitlementsFilePath(app);
  try {
    const dir = path.dirname(filePath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

    if (!signedBundle || !verifyPayloadSignature(signedBundle, customPublicKeyPem, app) ||
        !isValidEntitlementTimestamp(signedBundle.updatedAt)) {
      clearEntitlementsCache(app);
      return { ok: false, plan: "FREE", error: "Assinatura de entitlements inválida." };
    }

    const activeContext = getActiveEntitlementContext(app);
    if (!activeContext || signedBundle.userId !== activeContext.userId) {
      clearEntitlementsCache(app);
      return { ok: false, plan: "FREE", error: "Entitlements não correspondem à sessão ativa." };
    }

    const cleanRecord = {
      userId: signedBundle.userId || null,
      plan: String(signedBundle.plan || "FREE").toUpperCase() === "VIP" ? "VIP" : "FREE",
      hasCommunityFeedback: Boolean(signedBundle.hasCommunityFeedback),
      updatedAt: String(signedBundle.updatedAt),
      _sig: signedBundle._sig,
    };
    fs.writeFileSync(filePath, JSON.stringify(cleanRecord, null, 2), "utf8");
    if (!bindToActiveSession(cleanRecord, app)) {
      clearEntitlementsCache(app);
      return { ok: false, plan: "FREE", error: "Falha ao vincular entitlements ao dispositivo ativo." };
    }
    if (communityModule && typeof communityModule.invalidateCommunityCache === "function") {
      communityModule.invalidateCommunityCache();
    }
    return { ok: true, plan: cleanRecord.plan };
  } catch (err) {
    console.error("[Entitlements] Erro ao gravar user-entitlements.json:", err);
    return { ok: false, error: err?.message || "Erro de gravação" };
  }
}

function clearEntitlementsCache(app) {
  const filePath = getEntitlementsFilePath(app);
  try {
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  } catch (_) {}
  clearActiveSessionBinding(app);
  if (communityModule && typeof communityModule.invalidateCommunityCache === "function") {
    communityModule.invalidateCommunityCache();
  }
}

function checkEntitlement(entitlementKey, app, customPublicKeyPem = null) {
  const current = getStoredEntitlements(app, customPublicKeyPem);
  const meta =
    typeof entitlementKey === "string" && Object.hasOwn(ENTITLEMENT_CATALOG, entitlementKey)
      ? ENTITLEMENT_CATALOG[entitlementKey]
      : null;

  // FAIL-CLOSED: chaves desconhecidas ou com erro de digitação não são liberadas
  if (!meta) {
    return {
      allowed: false,
      hasAccess: false,
      plan: current.plan,
      entitlement: entitlementKey,
      reason: "UNKNOWN_ENTITLEMENT",
      message: "Recurso não catalogado ou acesso não autorizado.",
    };
  }

  if (!meta.isVip && !meta.isCommunity) {
    return {
      allowed: true,
      hasAccess: true,
      plan: current.plan,
      entitlement: entitlementKey,
      name: meta.name,
    };
  }

  if (meta.isCommunity) {
    if (current.isVip || current.supremacyActive) {
      return {
        allowed: true,
        hasAccess: true,
        plan: current.plan,
        entitlement: entitlementKey,
        name: meta.name,
        source: current.supremacyActive ? "SUPREMACY_COMMUNITY" : "PLAN_VIP",
      };
    }
    return {
      allowed: false,
      hasAccess: false,
      plan: current.plan,
      entitlement: entitlementKey,
      name: meta.name,
      reason: "COMMUNITY_REQUIRED",
      message: `O recurso '${meta.name}' requer participação na comunidade Supremacy com feedback validado.`,
    };
  }

  if (meta.isVip) {
    if (meta.inHomologation) {
      return {
        allowed: current.isVip,
        hasAccess: current.isVip,
        plan: current.plan,
        entitlement: entitlementKey,
        name: meta.name,
        inHomologation: true,
        message: "Infraestrutura de relays dedicados em homologação (em implantação).",
      };
    }

    if (current.isVip) {
      return {
        allowed: true,
        hasAccess: true,
        plan: "VIP",
        entitlement: entitlementKey,
        name: meta.name,
      };
    }

    return {
      allowed: false,
      hasAccess: false,
      plan: "FREE",
      entitlement: entitlementKey,
      name: meta.name,
      benefit: meta.benefit,
      reason: "VIP_REQUIRED",
      message: `O recurso '${meta.name}' requer assinatura VIP ativa do Raul Otimização.`,
    };
  }

  return { allowed: false, hasAccess: false, reason: "UNKNOWN" };
}

const NETWORK_ENTITLEMENT_KEYS = {
  DNS_ADVANCED_BENCHMARK: "network.dns_advanced_benchmark",
  DNS_PROVIDER_RANKING: "network.dns_provider_ranking",
  DNS_ADVANCED_HISTORY: "network.dns_advanced_history",
  MTU_ADVANCED: "network.mtu_advanced",
  BUFFERBLOAT_ADVANCED: "network.bufferbloat_advanced",
  MULTI_PATH_BENCHMARK: "network.multi_path_benchmark",
  ROUTE_COMPARISON: "network.route_comparison",
  ADVANCED_GAME_PROFILES: "network.advanced_game_profiles",
  SMART_ROUTING: "network.smart_routing",
  RELAY_CONNECTION: "network.relay_connection",
  RELAY_MONITORING: "network.relay_monitoring",
};

const ENTITLEMENTS_METADATA = ENTITLEMENT_CATALOG;

const FREE_FEATURES = [
  { id: "network.connection_state", name: "Estado da Conexão em Tempo Real" },
  { id: "network.adapter_identification", name: "Identificação do Adaptador de Rede" },
  { id: "network.ip_shield", name: "Visualização Protegida de IPs" },
  { id: "network.basic_ping", name: "Ping Básico para Gateway e Internet" },
  { id: "network.basic_latency_jitter", name: "Teste Básico de Latência e Jitter" },
  { id: "network.basic_dns_scan", name: "Varredura do DNS Atualmente Configurado" },
  { id: "network.flush_dns", name: "Limpeza de Cache DNS do Windows" },
  { id: "network.restore_dhcp_dns", name: "Restauração de DNS Automático (DHCP)" },
  { id: "network.manual_dns_apply", name: "Aplicação Manual do DNS Escolhido" },
  { id: "network.basic_traceroute", name: "Mapeamento Básico de Saltos da Rota" },
  { id: "network.basic_diagnostics", name: "Diagnóstico Básico de Rede (Winsock/TCP-IP)" },
];

function getAllEntitlements(app) {
  const current = getStoredEntitlements(app);
  const matrix = {};

  for (const [key, meta] of Object.entries(ENTITLEMENT_CATALOG)) {
    let hasAccess = false;
    if (!meta.isVip && !meta.isCommunity) {
      hasAccess = true;
    } else if (meta.isCommunity) {
      hasAccess = current.isVip || current.supremacyActive;
    } else if (meta.isVip) {
      hasAccess = current.isVip;
    }

    matrix[key] = {
      hasAccess,
      name: meta.name,
      category: meta.category,
      benefit: meta.benefit || null,
      isVip: Boolean(meta.isVip),
      isCommunity: Boolean(meta.isCommunity),
      inHomologation: Boolean(meta.inHomologation),
    };
  }

  return {
    ok: true,
    plan: current.plan,
    isVip: current.isVip,
    supremacyUnlocked: current.supremacyActive,
    entitlements: matrix,
  };
}

function registerEntitlementsHandlers(ipcMain, app) {
  ipcMain.handle("entitlements:get-all", async () => {
    return getAllEntitlements(app);
  });

  ipcMain.handle("entitlements:check", async (_e, payload) => {
    const key = payload?.entitlement || payload?.key;
    if (!key) return { ok: false, allowed: false, error: "Chave de entitlement não informada." };
    const result = checkEntitlement(key, app);
    return { ok: true, ...result };
  });

  ipcMain.handle("entitlements:get-account-summary", async () => {
    const current = getStoredEntitlements(app);
    let sessionUser = null;

    try {
      const authMod = require("./authDesktop.cjs");
      if (typeof authMod.readSecureSession === "function") {
        sessionUser = authMod.readSecureSession(app)?.user || null;
      }
    } catch (_) {}

    const matrix = getAllEntitlements(app);
    const accessible = Object.values(matrix.entitlements).filter((e) => e.hasAccess).length;
    const total = Object.keys(matrix.entitlements).length;

    return {
      ok: true,
      plan: current.plan,
      isVip: current.isVip,
      supremacyUnlocked: current.supremacyActive,
      user: sessionUser || {
        username: "Usuário Raul",
        provider: "local",
      },
      stats: {
        accessibleFeatures: accessible,
        totalFeatures: total,
      },
    };
  });
}

module.exports = {
  ENTITLEMENT_CATALOG,
  NETWORK_ENTITLEMENT_KEYS,
  ENTITLEMENTS_METADATA,
  FREE_FEATURES,
  canonicalizeEntitlementPayload,
  isValidEntitlementTimestamp,
  verifyPayloadSignature,
  checkEntitlement,
  getAllEntitlements,
  saveVerifiedEntitlements,
  clearEntitlementsCache,
  getStoredEntitlements,
  readSignedCommunityFlag,
  registerEntitlementsHandlers,
};
