const encoder = new TextEncoder();

export function validTopicString(value: string) {
  return value.length > 0 && !value.includes('\0') && !/[\uD800-\uDFFF]/u.test(value)
    && encoder.encode(value).length <= 65_535;
}

export function isValidPublishTopic(topic: string) {
  return validTopicString(topic) && !/[+#]/.test(topic);
}
