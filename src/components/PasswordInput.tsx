"use client";
import { useState } from "react";

export default function PasswordInput({ name, autoComplete = "current-password" }: { name: string; autoComplete?: string }) {
  const [visible, setVisible] = useState(false);
  return <div className="password-input-wrap">
    <input name={name} type={visible ? "text" : "password"} autoComplete={autoComplete} required />
    <button type="button" className="password-toggle" onClick={() => setVisible((v) => !v)} aria-label={visible ? "Ocultar contraseña" : "Mostrar contraseña"} aria-pressed={visible}>
      {visible ? "Ocultar" : "Mostrar"}
    </button>
  </div>;
}
