import { MetadataRoute } from "next";
import { getProductosActivos } from "@/lib/actions";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const baseUrl = (process.env.NEXT_PUBLIC_SITE_URL || "https://minimarket-flor.vercel.app").replace(/\/$/, "");
  const now = new Date();

  const staticRoutes: MetadataRoute.Sitemap = [
    {
      url: baseUrl,
      lastModified: now,
      changeFrequency: "daily",
      priority: 1,
    },
    {
      url: `${baseUrl}/nosotros`,
      lastModified: now,
      changeFrequency: "weekly",
      priority: 0.8,
    },
  ];

  try {
    const productos = await getProductosActivos();
    const productRoutes: MetadataRoute.Sitemap = productos.slice(0, 500).map((p) => ({
      url: `${baseUrl}/productos/${encodeURIComponent(p.id)}`,
      lastModified: now,
      changeFrequency: "daily",
      priority: 0.7,
    }));
    return [...staticRoutes, ...productRoutes];
  } catch {
    return staticRoutes;
  }
}
