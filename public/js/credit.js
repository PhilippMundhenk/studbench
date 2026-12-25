// The credit of somebody else's model (#146, #149): the licence its header names (`0 !LICENSE`) as links to
// the licence texts. Models of the LDraw Official Model Repository carry CC BY 4.0, CC0 1.0, "CC BY 2.0 and
// CC BY 4.0" (older models) or the legacy CCAL 2.0, which is CC BY 2.0 (Studstash ADR 0009). A licence this
// module does not know gets no link: the header's own words are shown as they are. Pure, tested in node.

export const LICENCE_TEXTS = Object.freeze({
  cc0: Object.freeze({ name: 'CC0 1.0', url: 'https://creativecommons.org/publicdomain/zero/1.0/' }),
  by2: Object.freeze({ name: 'CC BY 2.0', url: 'https://creativecommons.org/licenses/by/2.0/' }),
  by4: Object.freeze({ name: 'CC BY 4.0', url: 'https://creativecommons.org/licenses/by/4.0/' }),
  ccal: Object.freeze({ name: 'CCAL 2.0 (CC BY 2.0)', url: 'https://creativecommons.org/licenses/by/2.0/' }),
});

/** The licence texts a `0 !LICENSE` line names, in the order CC0, CCAL, CC BY 2.0, CC BY 4.0: [{ name, url }]. */
export function licenceLinks(licence) {
  const text = String(licence ?? '');
  const out = [];
  if (/\bCC0\b/i.test(text)) out.push(LICENCE_TEXTS.cc0);
  if (/\bCCAL\b/i.test(text)) out.push(LICENCE_TEXTS.ccal);
  else if (/\bCC[\s-]*BY[\s-]*2\.0\b/i.test(text)) out.push(LICENCE_TEXTS.by2);
  if (/\bCC[\s-]*BY[\s-]*4\.0\b/i.test(text)) out.push(LICENCE_TEXTS.by4);
  return out;
}
