import { getProductosActivos, getBannersActivos, getWebConfig, getEmpresaConfig } from "@/lib/actions";
import TiendaCatalog from "@/components/productos/TiendaCatalog";

export default async function Home() {
  // Carga paralela en el servidor deduplicada con RootLayout (cero lecturas redundantes)
  const [productos, banners, config, empresa] = await Promise.all([
    getProductosActivos(),
    getBannersActivos(),
    getWebConfig(),
    getEmpresaConfig(),
  ]);

  return (
    <TiendaCatalog
      productos={productos}
      banners={banners}
      config={config}
      empresa={empresa}
    />
  );
}
