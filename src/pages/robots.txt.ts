/** robots.txt: на боевом домене (PUBLIC_INDEX=1) – всё открыто, кроме служебного, и ссылка на карту сайта;
    на показе в GitHub Pages – закрыто (GitHub Actions всё равно кладёт сюда Disallow: /, см. .github/workflows). */
import type { APIRoute } from 'astro';

export const GET: APIRoute = ({ site }) => {
  const base = (import.meta.env.BASE_URL || '/').replace(/\/$/, '');
  /* магазин в корне домена (PUBLIC_SHOP_ROOT=1) или в подпапке /v1/ – как в site.ts */
  const shop = import.meta.env.PUBLIC_SHOP_ROOT === '1' ? '' : '/v1';
  const body =
    import.meta.env.PUBLIC_INDEX === '1'
      ? [
          'User-agent: *',
          `Disallow: ${base}${shop}/admin/`,
          `Disallow: ${base}${shop}/account/`,
          `Disallow: ${base}${shop}/checkout/`,
          `Disallow: ${base}${shop}/checkout-paid/`,
          `Disallow: ${base}${shop}/favorites/`,
          `Disallow: ${base}/concepts/`,
          `Disallow: ${base}/new/`,
          '',
          `Sitemap: ${new URL(`${base}${shop}/sitemap.xml`, site).href}`,
          '',
        ].join('\n')
      : 'User-agent: *\nDisallow: /\n';
  return new Response(body, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
};
