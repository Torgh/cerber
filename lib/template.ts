/** The cooperative's own form of a letter ("wzór z Załącznika nr 1"), saved as text with {fields} that Cerber fills in. */
export const TEMPLATE_FIELDS = {
  nadawca: "[imię i nazwisko]",
  adres: "[adres i kontakt]",
  miejscowość: "[miejscowość]",
  data: "{data}",
  spółdzielnia: "[nazwa spółdzielni]",
  "adres spółdzielni": "[adres spółdzielni]",
  sprawa: "[czego dotyczy]",
  opis: "[opisz sprawę]",
  żądania: "[wymień żądania]",
} as const;

export type TemplateField = keyof typeof TEMPLATE_FIELDS;

/** Fills in what is known; the rest stays as a [gap] for the check before sending. "{data}" waits for the day of sending. */
export function fillTemplate(template: string, values: Partial<Record<TemplateField, string>>): string {
  return template.replace(/\{([^{}\n]{2,30})\}/g, (raw, name: string) => {
    const key = name.trim().toLowerCase() as TemplateField;
    return key in TEMPLATE_FIELDS ? values[key]?.trim() || TEMPLATE_FIELDS[key] : raw;
  });
}

/** Fields in a template that Cerber does not know (a typo, usually). */
export function unknownFields(template: string): string[] {
  return [...template.matchAll(/\{([^{}\n]*)\}/g)].map((m) => m[1]).filter((n) => !(n.trim().toLowerCase() in TEMPLATE_FIELDS));
}
