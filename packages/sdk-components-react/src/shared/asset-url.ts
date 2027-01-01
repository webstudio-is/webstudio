export const resolveAssetUrl = (src: string) => {
  // Fetch rejects relative URLs that inherit credentials from the page.
  const base = new URL(document.baseURI);
  base.username = "";
  base.password = "";
  return new URL(src, base);
};
