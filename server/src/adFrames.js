// Banner ads, shown on the website inside an iframe. They are served from the API's address so that
// ad code gets storage of its own and can never read the website's login tokens.
const page = (body) =>
  `<!DOCTYPE html><html><head><meta name="robots" content="noindex"><style>body{margin:0;display:flex;justify-content:center;align-items:center;background:transparent}</style></head><body>${body}</body></html>`;

const FRAMES = {
  banner: page(
    `<script>atOptions={'key':'8417b3157620135216b059f29af06f81','format':'iframe','height':60,'width':468,'params':{}};</script>` +
      `<script src="https://www.highrevenueformat.com/8417b3157620135216b059f29af06f81/invoke.js"></script>`
  ),
  native: page(
    `<script async data-cfasync="false" src="https://pl31071011.profitableratecpmnetwork.com/0394f33bf0cafb685aff8d4cda2c24b0/invoke.js"></script>` +
      `<div id="container-0394f33bf0cafb685aff8d4cda2c24b0"></div>`
  ),
};

/** The page for /ads/frame/<kind>, or null when the path is something else. */
export function adFrame(pathname) {
  const kind = String(pathname).match(/^\/ads\/frame\/(banner|native)$/)?.[1];
  if (!kind) return null;
  return new Response(FRAMES[kind], {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "private, max-age=300",
      "Content-Security-Policy": "frame-ancestors https://offstream.co https://www.offstream.co http://localhost:*",
    },
  });
}
