import { createPortal } from "react-dom";

// As páginas usam transform na animação de entrada, e isso desloca elementos "fixed".
// Fora delas o diálogo cobre a janela inteira, mesmo com a página rolada.
export default function ModalPortal({ children }) {
  return createPortal(children, document.querySelector(".app") || document.body);
}
