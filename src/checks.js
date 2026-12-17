// Page-local signals only. Extensions can run without adding anything to the DOM.
const expected = new URL("app.js", location.href).href;
const original = document.currentScript;
const findings = new Set();
function inspect(el) {
  if (el.nodeType !== 1) return;
  if (el.localName === "script" && (el !== original || el.src !== expected))
    findings.add("Unexpected script element");
  if (
    [...el.attributes].some((a) =>
      /^(moz|chrome|safari-web)-extension:/i.test(a.value),
    )
  )
    findings.add("Extension resource reference");
  if ([...el.attributes].some((a) => /^on[a-z]+$/i.test(a.name)))
    findings.add("Inline event handler");
}
function scan(root) {
  inspect(root);
  root.querySelectorAll?.("*").forEach(inspect);
}
scan(document);
new MutationObserver((records) => {
  for (const change of records) {
    if (change.type === "attributes") inspect(change.target);
    for (const el of change.addedNodes) scan(el);
  }
}).observe(document, {
  subtree: true,
  childList: true,
  attributes: true,
  attributeFilter: ["src", "href", "onclick", "onload", "onerror"],
});
document.addEventListener("securitypolicyviolation", (e) => {
  if (e.effectiveDirective.startsWith("script-src"))
    findings.add("Script blocked by content security policy");
});
export function checks() {
  scan(document);
  return [
    [
      "Connection",
      location.protocol === "https:"
        ? "HTTPS"
        : isSecureContext
          ? "Local secure context"
          : "Insecure HTTP",
    ],
    ["Web Crypto", crypto.subtle ? "Available" : "Unavailable"],
    ["Browser locks", navigator.locks ? "Available" : "Unavailable"],
    [
      "Script signals",
      findings.size
        ? [...findings].join(" · ")
        : "No unexpected scripts observed",
    ],
    ["VPN status", "Unknown · Check your device or VPN app"],
  ];
}
