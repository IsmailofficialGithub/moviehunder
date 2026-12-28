const OWN_HOSTS = ["offstream.co", "localhost", "127.0.0.1"];

/** True when an Origin/Referer value is our own site: exact host or a subdomain, never a lookalike. */
export function isOwnSiteUrl(value) {
  try {
    const { protocol, hostname } = new URL(value);
    if (!/^https?:$/.test(protocol)) return false;
    return OWN_HOSTS.includes(hostname) || hostname.endsWith(".offstream.co");
  } catch {
    return false;
  }
}
