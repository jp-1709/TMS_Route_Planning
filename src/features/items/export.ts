import type { SheetExport } from '@/lib/spreadsheet'
import type { ItemRow } from '@/services/models'

export const ITEM_EXPORT: SheetExport<ItemRow> = {
  sheet: 'Item Master',
  filename: 'item-master.xlsx',
  columns: [
    { header: 'Item Number', type: 'text', value: (i) => i.code },
    { header: 'Description', type: 'text', width: 38, value: (i) => i.description },
    { header: 'Packaging Type', type: 'text', value: (i) => i.packagingType },
    { header: 'Length (cm)', type: 'number', format: '0.0', value: (i) => i.lengthCm },
    { header: 'Width (cm)', type: 'number', format: '0.0', value: (i) => i.widthCm },
    { header: 'Height (cm)', type: 'number', format: '0.0', value: (i) => i.heightCm },
    { header: 'Weight (kg)', type: 'number', format: '0.0', value: (i) => i.weightKg },
    { header: 'CBM', type: 'number', format: '0.000000', value: (i) => i.cbm },
    { header: 'Cargo Type', type: 'text', value: (i) => i.cargoType },
  ],
}
