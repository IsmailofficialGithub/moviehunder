// The catalog's "this version will be discontinued" clip, which it sends in place of a movie.
export function isNoticeClip(url) {
  return /\/\/macdn\.aoneroom\.com\/other\//i.test(String(url || ""));
}
