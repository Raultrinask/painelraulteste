import React, { useEffect, useState } from "react";
import {
  Activity,
  Crosshair,
  Eye,
  EyeOff,
  Flame,
  Gamepad2,
  Gauge,
  Layers,
  ShieldAlert,
  Target,
  Zap,
} from "lucide-react";

export const INITIAL_DNS_PROVIDERS = [
  { id: "google", name: "Google Public DNS", primary: "8.8.8.8", secondary: "8.8.4.4", primaryIpv6: "2001:4860:4860::8888", secondaryIpv6: "2001:4860:4860::8844", total: null, dnsTime: null, routePing: null, note: "Alta velocidade, alcance global e estabilidade comprovada" },
  { id: "cloudflare", name: "Cloudflare (1.1.1.1)", primary: "1.1.1.1", secondary: "1.0.0.1", primaryIpv6: "2606:4700:4700::1111", secondaryIpv6: "2606:4700:4700::1001", total: null, dnsTime: null, routePing: null, note: "Foco em latência mínima e privacidade rigorosa" },
  { id: "cloudflare-sec", name: "Cloudflare Security", primary: "1.1.1.2", secondary: "1.0.0.2", primaryIpv6: "2606:4700:4700::1112", secondaryIpv6: "2606:4700:4700::1002", total: null, dnsTime: null, routePing: null, note: "Bloqueio automático de malware, phishing e botnets" },
  { id: "opendns", name: "OpenDNS (Cisco)", primary: "208.67.222.222", secondary: "208.67.220.220", primaryIpv6: "2620:119:35::35", secondaryIpv6: "2620:119:53::53", total: null, dnsTime: null, routePing: null, note: "Infraestrutura Cisco de alta confiabilidade" },
  { id: "opendns-family", name: "OpenDNS FamilyShield", primary: "208.67.222.123", secondary: "208.67.220.123", total: null, dnsTime: null, routePing: null, note: "Proteção familiar com bloqueio de conteúdo nocivo" },
  { id: "quad9", name: "Quad9 (Segurança)", primary: "9.9.9.9", secondary: "149.112.112.112", primaryIpv6: "2620:fe::fe", secondaryIpv6: "2620:fe::9", total: null, dnsTime: null, routePing: null, note: "Bloqueio inteligente de ameaças cibernéticas" },
  { id: "quad9-unsec", name: "Quad9 Unsecured", primary: "9.9.9.10", secondary: "149.112.112.10", total: null, dnsTime: null, routePing: null, note: "Sem filtragem de conteúdo ou listas de bloqueio" },
  { id: "adguard", name: "AdGuard DNS", primary: "94.140.14.14", secondary: "94.140.15.15", primaryIpv6: "2a10:50c0::ad1:ff", secondaryIpv6: "2a10:50c0::ad2:ff", total: null, dnsTime: null, routePing: null, note: "Bloqueio nativo de anúncios e rastreadores" },
  { id: "adguard-unfiltered", name: "AdGuard Unfiltered", primary: "94.140.14.140", secondary: "94.140.14.141", total: null, dnsTime: null, routePing: null, note: "Servidores rápidos sem bloqueio de publicidade" },
  { id: "nextdns", name: "NextDNS", primary: "45.90.28.0", secondary: "45.90.30.0", primaryIpv6: "2a07:a8c0::", secondaryIpv6: "2a07:a8c1::", total: null, dnsTime: null, routePing: null, note: "DNS moderno de baixíssima latência" },
];

export const GAME_ICONS = {
  cs2: Crosshair,
  valorant: Target,
  fortnite: Flame,
  apex: Zap,
  r6: ShieldAlert,
  dota2: Activity,
  overwatch2: Target,
  rocketleague: Gauge,
  deadlock: Crosshair,
  pubg: Flame,
  roblox: Gamepad2,
  minecraft: Layers,
  cod: ShieldAlert,
  lol: Activity,
  gta5: Gauge,
  fc25: Activity,
};


// O endereço real só entra na tela depois de revelado: o borrão cobre um texto
// fictício, então captura de tela ou inspeção não recuperam o IP.
const IP_MASK = "000.000.000.000";

export const isIp = value => /^\d{1,3}(\.\d{1,3}){3}$|^[\da-f:]*:[\da-f:]+$/i.test(String(value || "").trim());

export function BlurredIp({ ip, fallback = "---", hideAll = true, className = "", showIcon = true }) {
  const [revealed, setRevealed] = useState(false);
  useEffect(() => { setRevealed(false); }, [hideAll]);
  if (!ip || ip === "---") {
    return <span className={`font-mono text-xs font-semibold text-[var(--text-secondary)] ${className}`}>{fallback}</span>;
  }
  const isBlurred = hideAll && !revealed;
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        setRevealed(!revealed);
      }}
      title={isBlurred ? "Endereço protegido por privacidade. Clique para revelar." : "Clique para ocultar o endereço IP."}
      aria-label={isBlurred ? "Endereço IP oculto. Clique para revelar." : `Endereço IP ${ip}. Clique para ocultar.`}
      className={`inline-flex items-center gap-1.5 group cursor-pointer text-left transition-all rounded px-1.5 py-0.5 ${
        isBlurred ? "bg-[var(--surface-secondary)] hover:bg-[var(--surface-hover)] border border-[var(--border-color)]" : "hover:bg-[var(--surface-hover)]"
      } ${className}`}
    >
      <span className={`font-mono text-xs font-semibold select-none ${isBlurred ? "ip-mask text-[var(--text-secondary)]" : "text-[var(--text-primary)]"}`}>
        {isBlurred ? IP_MASK : ip}
      </span>
      {showIcon && (
        <span className="text-[var(--text-muted)] group-hover:text-[var(--text-primary)] transition-colors shrink-0">
          {isBlurred ? <EyeOff size={11} /> : <Eye size={11} className="text-[var(--text-secondary)]" />}
        </span>
      )}
    </button>
  );
}
