export interface ProductSizeGuide {
    enabled: true;
    title: string;
    unit: 'cm' | 'inches';
    columns: string[];
    rows: string[][];
    instructions?: string;
    imageUrl?: string;
}
export interface ProductPersonalization {
    enabled: true;
    required: boolean;
    label: string;
    instructions?: string;
    maxLength: number;
}
function record(value: unknown): Record<string, unknown> {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid product settings');
    return value as Record<string, unknown>;
}
function text(value: unknown, maximum: number, label: string) {
    if (typeof value !== 'string') throw new Error(`${label} must be text`);
    const result = value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim();
    if (result.length > maximum) throw new Error(`${label} must be ${maximum} characters or fewer`);
    return result;
}
export function normalizeProductSizeGuide(value: unknown): ProductSizeGuide | undefined {
    if (value == null) return undefined;
    const input = record(value); if (input.enabled === false) return undefined;
    if (input.enabled !== true) throw new Error('Choose whether the size guide is enabled');
    const title = text(input.title ?? 'Size guide', 100, 'Size guide title');
    if (!title) throw new Error('Add a size guide title');
    if (!['cm', 'inches'].includes(String(input.unit))) throw new Error('Choose cm or inches');
    if (!Array.isArray(input.columns) || input.columns.length > 8 || !Array.isArray(input.rows) || input.rows.length > 30) throw new Error('A size guide supports up to 8 columns and 30 rows');
    const columns = input.columns.map(item => text(item, 50, 'Column heading'));
    const rows = input.rows.map(row => {
        if (!Array.isArray(row) || row.length !== columns.length) throw new Error('Each size row must match the column headings');
        return row.map(item => text(item, 80, 'Measurement'));
    });
    const imageUrl = input.imageUrl ? text(input.imageUrl, 2000, 'Size guide image') : undefined;
    if (imageUrl) { try { if (!['http:', 'https:'].includes(new URL(imageUrl).protocol)) throw new Error(); } catch { throw new Error('Size guide image must use an HTTP or HTTPS URL'); } }
    if (rows.length && (columns.length < 2 || columns.some(item => !item) || rows.some(row => row.some(item => !item)))) throw new Error('Complete every size guide heading and measurement');
    if (!rows.length && !imageUrl) throw new Error('Add a measurement table or upload a size guide image');
    return { enabled: true, title, unit: input.unit as ProductSizeGuide['unit'], columns, rows, instructions: input.instructions ? text(input.instructions, 1500, 'Measuring instructions') : undefined, imageUrl };
}
export function normalizeProductPersonalization(value: unknown): ProductPersonalization | undefined {
    if (value == null) return undefined;
    const input = record(value); if (input.enabled === false) return undefined;
    if (input.enabled !== true || typeof input.required !== 'boolean') throw new Error('Choose the personalization settings');
    const label = text(input.label ?? 'Personalization', 100, 'Personalization label');
    const maxLength = Number(input.maxLength ?? 300);
    if (!label || !Number.isInteger(maxLength) || maxLength < 1 || maxLength > 500) throw new Error('Set a personalization label and a limit between 1 and 500 characters');
    return { enabled: true, label, required: input.required, maxLength, instructions: input.instructions ? text(input.instructions, 1000, 'Personalization instructions') : undefined };
}
export function validateProductPersonalization(settings: unknown, value: unknown) {
    const config = normalizeProductPersonalization(settings);
    const answer = text(value ?? '', config?.maxLength ?? 500, config?.label ?? 'Personalization');
    if (!config && answer) throw new Error('This product no longer accepts personalization. Update it in your basket.');
    if (config?.required && !answer) throw new Error(`Please provide ${config.label.toLowerCase()} before checkout`);
    return answer;
}
