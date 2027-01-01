/** Just enough JSON Schema to check a request body against a model's published document, written separately from the adapter. */
type Node = Record<string, any>;

export function inputOf(doc: Node): Node {
  const post = Object.values<Node>(doc.paths).find((p) => p.post?.requestBody)!.post;
  return post.requestBody.content['application/json'].schema;
}

export function problems(doc: Node, schema: Node, value: unknown, at = 'body'): string[] {
  if (schema.$ref) {
    const { $ref, ...rest } = schema;
    return problems(doc, { ...doc.components.schemas[$ref.split('/').pop()], ...rest }, value, at);
  }
  const found: string[] = [];
  for (const part of schema.allOf ?? []) found.push(...problems(doc, part, value, at));
  const union: Node[] | undefined = schema.anyOf ?? schema.oneOf;
  if (union) {
    const tries = union.map((option) => problems(doc, option, value, at));
    if (!tries.some((t) => t.length === 0)) found.push(`${at}: no alternative fits ${JSON.stringify(value)} (${tries.flat().join('; ')})`);
    if (!schema.properties) return found;
  }
  if (schema.const !== undefined && schema.const !== value) found.push(`${at}: must be ${schema.const}`);
  if (schema.enum && !schema.enum.includes(value)) found.push(`${at}: ${JSON.stringify(value)} is not one of ${schema.enum.join(', ')}`);

  const actual = value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value === 'number' ? 'number' : typeof value;
  const allowed: string[] = [schema.type ?? []].flat();
  const fits = allowed.length === 0 || allowed.includes(actual) || (allowed.includes('integer') && Number.isInteger(value));
  if (!fits) return [...found, `${at}: ${JSON.stringify(value)} is not ${allowed.join(' or ')}`];

  if (typeof value === 'number') {
    if (value < (schema.minimum ?? -Infinity) || value > (schema.maximum ?? Infinity)) found.push(`${at}: ${value} is out of range`);
    if (value <= (schema.exclusiveMinimum ?? -Infinity) || value >= (schema.exclusiveMaximum ?? Infinity)) found.push(`${at}: ${value} is out of range`);
    if (schema.multipleOf && Math.abs(value / schema.multipleOf - Math.round(value / schema.multipleOf)) > 1e-9) found.push(`${at}: ${value} is not a multiple of ${schema.multipleOf}`);
  }
  if (typeof value === 'string') {
    if (value.length > (schema.maxLength ?? Infinity) || value.length < (schema.minLength ?? 0)) found.push(`${at}: wrong length`);
    if (schema.pattern && !new RegExp(schema.pattern).test(value)) found.push(`${at}: does not match ${schema.pattern}`);
  }
  if (Array.isArray(value)) {
    if (value.length > (schema.maxItems ?? Infinity) || value.length < (schema.minItems ?? 0)) found.push(`${at}: wrong number of items`);
    value.forEach((item, i) => found.push(...problems(doc, schema.items ?? {}, item, `${at}[${i}]`)));
  } else if (value && typeof value === 'object') {
    for (const name of schema.required ?? []) if (!(name in value)) found.push(`${at}.${name}: missing`);
    for (const [name, child] of Object.entries(value)) {
      if (schema.properties?.[name]) found.push(...problems(doc, schema.properties[name], child, `${at}.${name}`));
      else if (schema.type === 'object' && !schema.additionalProperties) found.push(`${at}.${name}: unknown`);
    }
  }
  return found;
}
