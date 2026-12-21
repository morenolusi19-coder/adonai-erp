import DocForm from "@/components/DocForm";
import { today } from "@/lib/money";
import { loadFormData } from "@/lib/tax/formdata";

export default async function Nueva() {
  const data = await loadFormData("compra");
  return (
    <>
      <h1>Registrar compra</h1>
      <p className="lead">Al registrar se guarda el documento, se calculan IVA y retenciones y se genera el asiento contable en un solo paso. Si algo falla, no se guarda nada.</p>
      <DocForm kind="compra" {...data} defaultDate={today()} />
    </>
  );
}
