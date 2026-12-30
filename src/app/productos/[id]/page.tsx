import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { getProductoById, getWebConfig, getEmpresaConfig } from "@/lib/actions";
import { serializeJsonLd } from "@/lib/utils/security";
import { isProductOutOfStock } from "@/lib/utils/catalogHelpers";
import ProductDetailActions from "@/components/productos/ProductDetailActions";

interface Props {
  params: Promise<{ id: string }>;
}

export async function generateMetadata({ params }: Props) {
  const { id } = await params;
  const product = await getProductoById(id);
  if (!product || !product.disponible) return { title: "Producto no encontrado" };

  return {
    title: product.nombre,
    description:
      product.descripcion?.slice(0, 160) ||
      `Consulta disponibilidad de ${product.nombre} en tienda.`,
    openGraph: product.imagenUrl
      ? {
          images: [product.imagenUrl],
        }
      : undefined,
  };
}

export default async function ProductPage({ params }: Props) {
  const { id } = await params;
  const [product, config, empresa] = await Promise.all([
    getProductoById(id),
    getWebConfig(),
    getEmpresaConfig(),
  ]);

  if (!product || !product.disponible) {
    notFound();
  }

  const showPricesGlobal = Boolean(config?.mostrarPrecios);
  const debeMostrarPrecio = Boolean(
    showPricesGlobal && product.mostrarPrecioWeb !== false && product.precio > 0
  );
  const agotado = isProductOutOfStock(product);

  const productSchema: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: product.nombre,
    image: product.imagenUrl ? [product.imagenUrl] : undefined,
    description: product.descripcion || undefined,
    category: product.categoria,
  };

  if (debeMostrarPrecio) {
    productSchema.offers = {
      "@type": "Offer",
      priceCurrency: "PEN",
      price: product.precio.toFixed(2),
      itemCondition: "https://schema.org/NewCondition",
      availability: agotado
        ? "https://schema.org/OutOfStock"
        : "https://schema.org/InStock",
    };
  }

  return (
    <div className="container mx-auto px-4 py-8 sm:py-12 max-w-6xl">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(productSchema) }}
      />

      <Link
        href="/"
        className="inline-flex items-center gap-2 text-sm font-semibold text-slate-600 dark:text-slate-400 hover:text-amber-500 mb-6 transition-colors"
      >
        <ArrowLeft className="w-4 h-4" />
        Volver al catálogo
      </Link>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-8 lg:gap-12 bg-white dark:bg-slate-900 p-5 sm:p-8 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm">
        <div className="relative aspect-square w-full rounded-2xl overflow-hidden bg-slate-100 dark:bg-slate-800">
          {product.imagenUrl ? (
            <Image
              src={product.imagenUrl}
              alt={product.nombre}
              fill
              className={`object-cover ${agotado ? "grayscale-[45%]" : ""}`}
              priority
              sizes="(max-width: 768px) 100vw, 480px"
            />
          ) : (
            <div className="w-full h-full bg-gradient-to-br from-amber-400 to-orange-500 flex items-center justify-center">
              <span className="text-white font-bold text-6xl uppercase">
                {product.nombre.substring(0, 2)}
              </span>
            </div>
          )}
        </div>

        <div className="flex flex-col justify-center">
          <div className="flex flex-wrap gap-2 mb-4">
            <span className="text-xs font-semibold tracking-wide uppercase bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300 px-3 py-1 rounded-full">
              {product.categoria}
            </span>
            {product.etiquetas?.slice(0, 6).map((tag) => (
              <span
                key={tag}
                className="text-xs font-medium tracking-wide uppercase bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 px-3 py-1 rounded-full"
              >
                {tag}
              </span>
            ))}
          </div>

          <h1 className="text-3xl sm:text-4xl font-extrabold text-slate-900 dark:text-white leading-tight mb-4">
            {product.nombre}
          </h1>

          {product.descripcion && (
            <p className="text-slate-600 dark:text-slate-300 leading-relaxed mb-6">
              {product.descripcion}
            </p>
          )}

          <ProductDetailActions
            product={product}
            showPricesGlobal={showPricesGlobal}
            whatsappPhone={config?.whatsapp || empresa?.telefono || "51970560023"}
          />
        </div>
      </div>
    </div>
  );
}
