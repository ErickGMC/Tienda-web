import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import Navbar from "@/components/ui/Navbar";
import { getComunidadConfig, getWebConfig, getEmpresaConfig } from "@/lib/actions";
import { getIAConfig } from "@/lib/rag/ragService";
import { AvisoGlobal } from "@/components/ui/ComunidadSection";
import Footer from "@/components/ui/Footer";
import WhatsAppFAB from "@/components/ui/WhatsAppFAB";
import Toast from "@/components/ui/Toast";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || "https://minimarket-flor.vercel.app";

export async function generateMetadata(): Promise<Metadata> {
  const [config, empresa] = await Promise.all([getWebConfig(), getEmpresaConfig()]);
  const storeName = config?.nombreTienda || empresa?.nombreComercial || "Minimarket Flor";
  const description =
    config?.descripcionTienda ||
    `Encuentra abarrotes, bebidas, lácteos, verduras y más en ${storeName}. Haz tu pedido rápido por WhatsApp.`;

  return {
    metadataBase: new URL(SITE_URL),
    title: {
      default: `${storeName} - Catálogo Virtual`,
      template: `%s | ${storeName}`,
    },
    description,
    keywords: ["minimarket", "abarrotes", "bodega", "delivery", "verduras", "frutas", storeName],
    authors: [{ name: storeName }],
    openGraph: {
      title: storeName,
      description,
      url: SITE_URL,
      siteName: storeName,
      locale: "es_PE",
      type: "website",
    },
    robots: {
      index: true,
      follow: true,
      googleBot: {
        index: true,
        follow: true,
        "max-video-preview": -1,
        "max-image-preview": "large",
        "max-snippet": -1,
      },
    },
  };
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // Carga en paralelo (deduplicada por React.cache + unstable_cache) e hidratada al cliente sin peticiones extra
  const [comunidad, config, empresa, iaConfig] = await Promise.all([
    getComunidadConfig(),
    getWebConfig(),
    getEmpresaConfig(),
    getIAConfig(),
  ]);

  const storeName = config?.nombreTienda || empresa?.nombreComercial || "Minimarket Flor";
  const rawPhone = (config?.whatsapp || empresa?.telefono || "51970560023").replace(/[^\d+]/g, "");
  const formattedPhone = rawPhone.startsWith("+") ? rawPhone : `+${rawPhone}`;
  const streetAddress = config?.ubicacion || empresa?.direccionFiscal || "Av. Principal 123";

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "GroceryStore",
    name: storeName,
    "@id": SITE_URL,
    url: SITE_URL,
    telephone: formattedPhone,
    priceRange: "S/",
    address: {
      "@type": "PostalAddress",
      streetAddress,
      addressCountry: "PE",
    },
  };

  return (
    <html lang="es" className={`${inter.variable} font-sans h-full antialiased`}>
      <head>
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
        />
      </head>
      <body className="min-h-full flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-50">
        <AvisoGlobal comunidad={comunidad} />
        <Navbar
          initialConfig={config}
          initialEmpresa={empresa}
          initialIaConfig={iaConfig}
        />
        <main className="flex-1 w-full relative">{children}</main>
        <Footer initialConfig={config} initialEmpresa={empresa} />
        <WhatsAppFAB initialConfig={config} initialEmpresa={empresa} />
        <Toast />
      </body>
    </html>
  );
}
