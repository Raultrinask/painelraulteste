import React from "react";

// Logo Oficial Raul Otimização — usa a imagem PNG oficial
export function RaulLogo({ size = 36, className = "" }) {
  return (
    <img
      src="./logo-raul.png"
      alt="Raul Otimização"
      width={size}
      height={size}
      draggable={false}
      className={`shrink-0 object-contain transition-transform duration-300 group-hover:scale-105 ${className}`}
      aria-hidden="true"
      style={{ imageRendering: "auto" }}
    />
  );
}

export default RaulLogo;
