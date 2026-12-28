// ============================================================
// RAUL OTIMIZAÇÃO — GLOBAL ENTITLEMENTS SERVICE (FAIL-CLOSED + ED25519)
// backend/src/services/entitlementsService.js
//
// Governança de Permissões + Assinatura Ed25519 para o cliente desktop.
// A chave privada nunca fica hardcoded no código; deve ser fornecida
// via ENTITLEMENTS_PRIVATE_KEY (ou injetada em testes).
// ============================================================

const crypto = require("crypto");
const { getDatabase } = require("../db/database.js");

const GLOBAL_ENTITLEMENT_CATALOG = {
  "dashboard.basic_indicators": { name: "Indicadores Básicos de Telemetria", isVip: false, category: "dashboard" },
  "dashboard.advanced_history": { name: "Histórico Avançado de Desempenho", isVip: true, category: "dashboard", benefit: "Análise histórica e gráficos de telemetria acumulada." },
  "dashboard.comparative_reports": { name: "Relatórios Comparativos do Sistema", isVip: true, category: "dashboard", benefit: "Comparações técnicas antes/depois de cada otimização." },

  "tweaks.basic_safe": { name: "Tweaks Básicos e Seguros", isVip: false, category: "tweaks" },
  "tweaks.compatibility_diag": { name: "Diagnóstico de Compatibilidade", isVip: false, category: "tweaks" },
  "tweaks.advanced_profiles": { name: "Perfis Avançados de Tweaks", isVip: true, category: "tweaks", benefit: "Ajustes de alta precisão para GPU e scheduler do Windows." },
  "tweaks.batch_apply": { name: "Aplicação em Lote de Tweaks", isVip: true, category: "tweaks", benefit: "Ativação com 1 clique de conjuntos completos de otimizações." },
  "tweaks.detailed_history": { name: "Histórico Detalhado de Aplicações", isVip: true, category: "tweaks", benefit: "Auditoria de todas as alterações feitas no registro." },

  "apps.basic_view": { name: "Visualização Básica de Aplicativos", isVip: false, category: "apps" },
  "apps.startup_query": { name: "Consulta da Inicialização do Windows", isVip: false, category: "apps" },
  "apps.advanced_management": { name: "Gerenciamento Avançado de Inicialização", isVip: true, category: "apps", benefit: "Desativação seletiva com proteção contra travamentos." },
  "apps.startup_profiles": { name: "Perfis Customizados de Inicialização", isVip: true, category: "apps", benefit: "Perfis Gamer e Trabalho para alternância rápida." },

  "gaming.basic_view": { name: "Visualização de Jogos e Recomendações", isVip: false, category: "gaming" },
  "gaming.advanced_profiles": { name: "Aplicação de Perfis Competitivos", isVip: true, category: "gaming", benefit: "Configurações profissionais para CS2, Valorant, Apex e mais." },
  "gaming.custom_tuning": { name: "Personalização Avançada de Jogos", isVip: true, category: "gaming", benefit: "Ajuste individual de afinidade de CPU e prioridade de processo." },

  "community.memory_ram": { name: "Gerenciamento de Memória RAM (Supremacy)", isCommunity: true, category: "memory", benefit: "Esvaziamento de Standby List e ajuste de compactação de kernel." },
  "memory.standby_purge": { name: "Limpeza de Standby List", isVip: false, category: "memory", benefit: "Liberação sob demanda da Standby List do Windows." },
  "memory.compression": { name: "Compactação de Memória", isVip: false, category: "memory", benefit: "Ajuste do MMAgent MemoryCompression." },
  "memory.advanced_tuning": { name: "Recursos Avançados de Memória", isVip: true, category: "memory", benefit: "Automação contínua de liberação de cache de memória." },

  "network.basic_diagnostics": { name: "Diagnósticos Essenciais e Ping", isVip: false, category: "network" },
  "network.adapter_identification": { name: "Identificação de Adaptadores e IPs", isVip: false, category: "network" },
  "network.flush_dns": { name: "Limpeza de Cache DNS e DHCP", isVip: false, category: "network" },
  "network.restore_dhcp_dns": { name: "Restauração de DNS Automático (DHCP)", isVip: false, category: "network" },
  "network.manual_dns_apply": { name: "Aplicação Manual do DNS Escolhido", isVip: false, category: "network" },
  "network.basic_traceroute": { name: "Mapeamento Básico de Saltos da Rota", isVip: false, category: "network" },
  "network.dns_advanced_benchmark": { name: "Benchmark Comparativo DNS", isVip: true, category: "network", benefit: "Identificação precisa do provedor DNS mais veloz." },
  "network.dns_provider_ranking": { name: "Ranking Completo de Provedores", isVip: true, category: "network", benefit: "Classificação em tempo real dos maiores servidores mundiais." },
  "network.dns_advanced_history": { name: "Histórico e Relatórios DNS", isVip: true, category: "network", benefit: "Acompanhamento cronológico de medições de latência DNS." },
  "network.mtu_advanced": { name: "Diagnóstico Avançado de MTU", isVip: true, category: "network", benefit: "Elimina fragmentação de pacotes em roteadores intermediários." },
  "network.bufferbloat_advanced": { name: "Diagnóstico de Bufferbloat sob Carga", isVip: true, category: "network", benefit: "Previne picos repentinos de ping sob uso pesado da rede." },
  "network.multi_path_benchmark": { name: "Benchmark Comparativo de Rotas", isVip: true, category: "network", benefit: "Mede latência, jitter e perda comparando destino e referência." },
  "network.route_comparison": { name: "Comparação Avançada de Rotas", isVip: true, category: "network", benefit: "Comprova visualmente estabilidade de jitter e latência." },
  "network.advanced_game_profiles": { name: "Catálogo Avançado de Perfis por Jogo", isVip: true, category: "network", benefit: "Mede latência real de servidores regionais." },
  "network.smart_routing": { name: "Seleção Inteligente de Rotas", isVip: true, category: "network", benefit: "Análise de rotas e recomendação de menor jitter." },
  "network.relay_connection": { name: "Conexão aos Relays Privados Raul", isVip: true, category: "network", inHomologation: true, benefit: "Infraestrutura de relays privados em implantação." },
  "network.relay_monitoring": { name: "Monitoramento Ativo de Relays", isVip: true, category: "network", inHomologation: true, benefit: "Telemetria de relays privados em implantação." },

  "community.hardware_bios": { name: "Diagnóstico Hardware e BIOS (Supremacy)", isCommunity: true, category: "hardware", benefit: "Detecção universal de placa-mãe, versão de BIOS e perfis XMP." },
  "hardware.bios_diagnostics": { name: "Diagnóstico Hardware e BIOS (Supremacy)", isVip: false, category: "hardware", benefit: "Detecção universal de placa-mãe, versão de BIOS e perfis XMP." },
  "hardware.advanced_reports": { name: "Relatórios Técnicos Aprofundados", isVip: true, category: "hardware", benefit: "Exportação de relatórios completos de sensores e barramentos." },

  "disk.basic_health": { name: "Saúde Básica e Armazenamento", isVip: false, category: "disk" },
  "disk.advanced_maintenance": { name: "Manutenção Avançada de SSD/TRIM", isVip: true, category: "disk", benefit: "Otimização profunda de leitura/escrita e integridade SMART." },

  "drivers.basic_info": { name: "Identificação de GPU e Versão de Driver", isVip: false, category: "drivers" },
  "drivers.advanced_management": { name: "Gerenciamento Avançado de Drivers", isVip: true, category: "drivers", benefit: "Instalação limpa e gerenciamento de perfis de vídeo." },

  "cleanup.basic_scan": { name: "Varredura Básica de Temporários", isVip: false, category: "cleanup" },
  "cleanup.basic_clean": { name: "Limpeza Segura de Arquivos Temporários", isVip: false, category: "cleanup" },
  "cleanup.deep_scan": { name: "Varredura Profunda de Sistema", isVip: true, category: "cleanup", benefit: "Detecção de caches ocultos, relatórios de erro e dumps antigos." },
  "cleanup.advanced_clean": { name: "Limpeza Avançada de Caches de Jogos", isVip: true, category: "cleanup", benefit: "Limpeza de shader caches de DirectX, Vulkan e launchers." },
  "cleanup.scheduled": { name: "Agendamento Automático de Limpeza", isVip: true, category: "cleanup", benefit: "Rotina automática em segundo plano sem intervenção manual." },
  "cleanup.app_residue": { name: "Resíduos e Rastros de Aplicativos", isVip: true, category: "cleanup", benefit: "Remoção de sobras em AppData e pastas temporárias." },
  "cleanup.custom_profiles": { name: "Perfis Personalizados de Limpeza", isVip: true, category: "cleanup", benefit: "Regras sob medida para limpeza seletiva." },
  "cleanup.space_history": { name: "Histórico de Espaço Liberado", isVip: true, category: "cleanup", benefit: "Acompanhamento de espaço liberado ao longo do tempo." },

  "debloater.basic_scan": { name: "Varredura de Componentes Instalados", isVip: false, category: "debloater" },
  "debloater.advanced_removal": { name: "Remoção Seletiva Avançada", isVip: true, category: "debloater", benefit: "Desinstalação de bloatwares nativos com proteção de integridade." },
  "debloater.custom_profiles": { name: "Perfis Customizados de Debloat", isVip: true, category: "debloater", benefit: "Perfis Gamer e Leve para limpeza seletiva de apps UWP." },

  "uninstaller.basic": { name: "Desinstalação Padrão de Programas", isVip: false, category: "uninstaller" },
  "uninstaller.leftover_cleanup": { name: "Limpeza Profunda de Resíduos e Rastros", isVip: true, category: "uninstaller", benefit: "Remove sobras de pastas no AppData e chaves órfãs do registro." },

  "services.basic_view": { name: "Consulta de Serviços e Status", isVip: false, category: "services" },
  "services.advanced_profiles": { name: "Perfis Otimizados de Serviços", isVip: true, category: "services", benefit: "Perfis Gamer, Produtividade e Seguro com 1 clique." },
  "services.batch_management": { name: "Gerenciamento em Lote de Serviços", isVip: true, category: "services", benefit: "Ajuste seguro de dezenas de serviços simultaneamente." },

  "repair.basic_diagnostics": { name: "Diagnóstico SFC e Saúde DISM", isVip: false, category: "repair" },
  "repair.advanced_automations": { name: "Automação de Reparo do Armazenamento de Componentes", isVip: true, category: "repair", benefit: "Restauração avançada da integridade de imagens do Windows." },
  "repair.component_cleanup": { name: "Limpeza do Repositório WinSxS", isVip: true, category: "repair", benefit: "Liberação de gigabytes no repositório de componentes do Windows." },

  "updater.basic_check": { name: "Verificação de Atualizações via Winget", isVip: false, category: "updater" },
  "updater.batch_update": { name: "Atualização em Lote com 1 Clique", isVip: true, category: "updater", benefit: "Atualização silenciosa e simultânea de todos os softwares instalados." },

  "components.basic_query": { name: "Consulta de Runtimes e Componentes", isVip: false, category: "components" },
  "components.advanced_management": { name: "Instalação Automática de Pacotes Essenciais", isVip: true, category: "components", benefit: "Download e instalação verificada de runtimes oficiais." },

  "registry.basic_scan": { name: "Varredura Básica de Registro", isVip: false, category: "registry" },
  "registry.backup": { name: "Backup e Ponto de Restauração", isVip: false, category: "registry" },
  "registry.advanced_tweaks": { name: "Ajustes Avançados de Latência de Registro", isVip: true, category: "registry", benefit: "Otimizações de registro com backup automático." },
  "registry.custom_profiles": { name: "Perfis Customizados de Registro", isVip: true, category: "registry", benefit: "Exportação e importação de perfis personalizados de tuning." },

  "benchmark.basic": { name: "Benchmark Básico de Framerate", isVip: false, category: "benchmark" },
  "benchmark.history": { name: "Histórico Comparativo e Exportação de Benchmarks", isVip: true, category: "benchmark", benefit: "Comparação de 1% low e frametime entre partidas." },
  "benchmark.comparisons": { name: "Comparações Avançadas e Exportação", isVip: true, category: "benchmark", benefit: "Geração de relatórios em CSV e gráficos de dispersão." },

  "obs.light_setup": { name: "OBS leve já configurado", category: "obs", isVip: true, benefit: "Download do OBS oficial já configurado para a placa de vídeo e o monitor do PC." },
};

function canonicalizeEntitlementPayload(data) {
  return JSON.stringify({
    userId: data.userId || null,
    plan: String(data.plan || "FREE").toUpperCase() === "VIP" ? "VIP" : "FREE",
    hasCommunityFeedback: Boolean(data.hasCommunityFeedback),
    updatedAt: String(data.updatedAt || ""),
  });
}

function getConfiguredPrivateKeyPem(customPrivateKeyPem = null) {
  const candidates = [customPrivateKeyPem, process.env.ENTITLEMENTS_PRIVATE_KEY];
  for (const rawCandidate of candidates) {
    if (!rawCandidate) continue;
    if (typeof rawCandidate === "object" && typeof rawCandidate.export === "function") {
      try {
        const exported = rawCandidate.export({ type: "pkcs8", format: "pem" });
        crypto.createPrivateKey(exported);
        return exported;
      } catch (_) {
        continue;
      }
    }
    if (typeof rawCandidate !== "string") continue;
    const normalized = rawCandidate.replace(/\\n/g, "\n").trim();
    if (!normalized.includes("BEGIN PRIVATE KEY")) continue;
    try {
      crypto.createPrivateKey(normalized);
      return normalized;
    } catch (_) {
      // PEM inválido ou placeholder: retorna null para não lançar HTTP 500
    }
  }
  return null;
}

class EntitlementsService {
  constructor(db, options = {}) {
    this.db = db || getDatabase();
    this.privateKeyPem = getConfiguredPrivateKeyPem(options.privateKeyPem);
  }

  calculateEntitlements(userId) {
    const user = userId ? this.db.getUserById(userId) : null;
    const isVip = user ? user.plan === "VIP" : false;
    const hasCommunityUnlock = userId ? !!this.db.getFeedbackByUserId(userId) : false;

    const entitlementsMap = {};

    for (const [key, meta] of Object.entries(GLOBAL_ENTITLEMENT_CATALOG)) {
      let hasAccess = false;
      if (!meta.isVip && !meta.isCommunity) {
        hasAccess = true;
      } else if (meta.isCommunity) {
        hasAccess = isVip || hasCommunityUnlock;
      } else if (meta.isVip) {
        hasAccess = isVip;
      }

      entitlementsMap[key] = {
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
      userId: user?.id || null,
      username: user?.username || "Convidado",
      plan: isVip ? "VIP" : "FREE",
      isVip,
      hasCommunityUnlock,
      communityStatus: hasCommunityUnlock ? "UNLOCKED" : "LOCKED",
      entitlements: entitlementsMap,
      generatedAt: new Date().toISOString(),
    };
  }

  /**
   * Gera payload assinado com Ed25519 para validação fail-closed no cliente desktop.
   * Retorna null caso nenhuma chave privada esteja configurada no backend.
   */
  signEntitlementsPayload(userId) {
    const privateKeyPem = this.privateKeyPem || getConfiguredPrivateKeyPem();
    if (!privateKeyPem) return null;

    const matrix = this.calculateEntitlements(userId);
    const payload = {
      userId: matrix.userId,
      plan: matrix.plan,
      hasCommunityFeedback: Boolean(matrix.hasCommunityUnlock),
      updatedAt: new Date().toISOString(),
    };

    try {
      const canonical = canonicalizeEntitlementPayload(payload);
      const sig = crypto.sign(null, Buffer.from(canonical, "utf8"), privateKeyPem).toString("base64");

      return {
        ...payload,
        _sig: sig,
      };
    } catch (_) {
      return null;
    }
  }

  /**
   * Validação FAIL-CLOSED para uma chave de entitlement
   */
  canAccess(userId, entitlementKey) {
    if (!Object.hasOwn(GLOBAL_ENTITLEMENT_CATALOG, entitlementKey)) {
      return {
        allowed: false,
        reason: "UNKNOWN_ENTITLEMENT",
        entitlement: entitlementKey,
        message: "Recurso não catalogado ou não autorizado.",
      };
    }

    const matrix = this.calculateEntitlements(userId);
    const item = matrix.entitlements[entitlementKey];
    if (!item) {
      return {
        allowed: false,
        reason: "UNKNOWN_ENTITLEMENT",
        entitlement: entitlementKey,
        message: "Recurso não catalogado ou não autorizado.",
      };
    }

    return {
      allowed: item.hasAccess,
      plan: matrix.plan,
      isVip: matrix.isVip,
      hasCommunityUnlock: matrix.hasCommunityUnlock,
      entitlement: entitlementKey,
      name: item.name,
      benefit: item.benefit,
    };
  }
}

module.exports = {
  EntitlementsService,
  GLOBAL_ENTITLEMENT_CATALOG,
  canonicalizeEntitlementPayload,
};
