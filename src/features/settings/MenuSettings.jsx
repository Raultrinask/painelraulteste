import React, { useState } from "react";
import { ArrowDown, ArrowUp, Star, Eye, EyeOff } from "lucide-react";
import { menu, reorder, matches } from "../../config/menu.mjs";
import { toggle, useMenu } from "../../store/menuStore.js";

function Action({ label, onClick, disabled, children, pressed }) {
  return <button type="button" title={label} aria-label={label} onClick={onClick} disabled={disabled} aria-pressed={pressed}
    className="rounded-lg p-2 text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)] aria-pressed:text-[var(--text-primary)] disabled:opacity-25">{children}</button>;
}

export default function MenuSettings() {
  const { prefs, save } = useMenu();
  const [query, setQuery] = useState("");
  const sort = (a,b) => prefs.order.indexOf(a.path) - prefs.order.indexOf(b.path);
  const groups = [
    { id: "favorites", title:"Favoritos", items:menu.flatMap(g=>g.items).filter(item=>prefs.pinned.includes(item.path)) },
    ...menu.map(g => ({...g, items:g.items.filter(i=>!prefs.pinned.includes(i.path))})),
  ];
  return <details className="rounded-xl border border-[var(--border-color)] bg-[var(--surface-secondary)] p-3 text-[var(--text-primary)]">
    <summary className="cursor-pointer text-sm font-semibold text-[var(--text-primary)]">Personalizar menu</summary>
    <p className="my-2 text-xs text-[var(--text-secondary)]">Favoritos aparecem primeiro no menu Otimizar. Itens ocultos continuam disponíveis pela busca. Use as setas para ordenar cada grupo.</p>
    <div className="flex flex-wrap items-center gap-2">
      <input className="min-w-0 flex-1 rounded-lg border border-[var(--input-border)] bg-[var(--input-background)] px-3 py-2 text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
        aria-label="Filtrar ferramentas do menu" placeholder="Filtrar ferramentas" value={query} onChange={e => setQuery(e.target.value)} />
      <button className="btn-ghost" onClick={() => { save({}); setQuery(""); }}>Restaurar padrão</button>
    </div>
    {groups.map(group => {
      const items = group.items.slice().sort(sort);
      if (!items.some(item=>matches(item,query))) return null;
      return <section key={group.id} className="mt-3"><h4 className="mb-1 text-xs font-semibold text-[var(--text-secondary)]">{group.title}</h4>
        {items.map((item,i) => {
          if (!matches(item, query)) return null;
          const {path,label} = item;
          const hidden = prefs.hidden.includes(path), favorite = prefs.pinned.includes(path);
          return <div key={path} className="flex items-center gap-1 border-t border-[var(--border-color)] py-1">
            <span className="min-w-0 flex-1">{label} {hidden && "· Oculto"}</span>
            <Action label={"Subir " + label} disabled={!i || Boolean(query)} onClick={() => save(reorder(prefs,items,i,-1))}><ArrowUp size={14}/></Action>
            <Action label={"Descer " + label} disabled={i===items.length-1 || Boolean(query)} onClick={() => save(reorder(prefs,items,i,1))}><ArrowDown size={14}/></Action>
            <Action label={"Favoritar " + label} disabled={path === "/"} pressed={favorite}
              onClick={() => save({...prefs, hidden:prefs.hidden.filter(p=>p!==path), pinned:toggle(prefs.pinned,path)})}><Star size={14}/></Action>
            <Action label={(hidden ? "Mostrar " : "Ocultar ") + label} disabled={path === "/"}
              onClick={() => save({...prefs, hidden:toggle(prefs.hidden,path)})}>{hidden ? <EyeOff size={14}/> : <Eye size={14}/>}</Action>
          </div>;
        })}
      </section>;
    })}
  </details>;
}
