import LivePanel from "@/components/LivePanel";

export default function Dashboard() {
  return (
    <>
      <h1>Panel</h1>
      <p className="lead">Situación contable al día. Se actualiza sola cada pocos segundos con lo que registre cualquier usuario.</p>
      <LivePanel />
    </>
  );
}
