import { createPortal } from "react-dom";
import { usePageActive } from "../lib/pageActive.js";

// A área das páginas (.main-content) usa contain: layout. Um elemento "fixed" dentro dela
// rola junto com a página em vez de cobrir a janela, por isso o diálogo é montado fora dela.
// within=".main-shell" cobre só a área abaixo do menu, que continua livre para uso.
export default function ModalPortal({ children, within = ".app" }) {
  // Páginas mantidas em segundo plano não podem mostrar o diálogo sobre outra aba.
  const active = usePageActive();
  return createPortal(
    <div style={{ display: active ? "contents" : "none" }}>{children}</div>,
    document.querySelector(within) || document.body
  );
}
