export default function Notice({ error, ok }: { error?: string; ok?: string }) {
  if (error) return <p className="msg err" role="alert">{error}</p>;
  if (ok) return <p className="msg ok" role="status">{ok === "1" ? "Cambios guardados." : ok}</p>;
  return null;
}
