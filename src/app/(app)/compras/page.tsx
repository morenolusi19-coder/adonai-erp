import LibroPage from "@/components/LibroPage";

export default function Page({ searchParams }: { searchParams: Promise<{ mes?: string; anio?: string; error?: string; ok?: string }> }) {
  return <LibroPage kind="compra" searchParams={searchParams} />;
}
