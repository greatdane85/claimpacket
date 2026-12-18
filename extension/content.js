function findAddresses() {
  if (document.querySelector('meta[name="claimpacket"]')) return [];
  const found = [];
  const push = (value) => {
    const text = String(value || '').replace(/\s+/g, ' ').trim();
    if (text.length < 8 || text.length > 180) return;
    if (!found.includes(text)) found.push(text);
  };

  document.querySelectorAll('address, [itemprop="streetAddress"], [data-address]').forEach((node) => {
    push(node.getAttribute('data-address') || node.textContent);
  });

  const pattern = /\b\d{1,6}\s+[A-Za-z0-9.'’\- ]{2,40}\s(?:Street|St|Avenue|Ave|Road|Rd|Drive|Dr|Lane|Ln|Boulevard|Blvd|Court|Ct|Way|Place|Pl|Highway|Hwy|Parkway|Pkwy)\.?(?:,?\s+[A-Za-z.'’\- ]{2,40}){0,2}(?:,?\s*(?:Texas|Florida|Mississippi|Louisiana|Alabama|TX|FL|MS|LA|AL))?(?:\s+\d{5})?/gi;
  const source = (document.body?.innerText || '').slice(0, 200000);
  const matches = source.match(pattern) || [];
  matches.slice(0, 8).forEach(push);
  return found.slice(0, 5);
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === 'claimpacket:scan') {
    sendResponse({ addresses: findAddresses() });
  }
});
