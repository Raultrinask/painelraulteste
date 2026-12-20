import { createContext, useContext } from "react";

// true enquanto a página está na tela. Páginas mantidas em segundo plano recebem false.
export const PageActiveContext = createContext(true);
export const usePageActive = () => useContext(PageActiveContext);
