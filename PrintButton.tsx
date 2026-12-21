"use client";
export default function PrintButton() {
  return <button type="button" className="ghost" onClick={() => window.print()}>Imprimir o guardar PDF</button>;
}
