import DocForm from "@/components/DocForm";
import { today } from "@/lib/money";
import { loadFormData } from "@/lib/tax/formdata";

export default async function Nueva() {
  const data = await loadFormData("venta");
  return (
    <>
      <h1>Registrar venta</h1>
      <p className="lead">Al registrar se guarda el documento, se calculan IVA y retenciones y se genera el asiento contable en un solo paso. Si algo falla, no se guarda nada.</p>
      <DocForm kind="venta" {...data} defaultDate={today()} />
    </>
  );
}
