ALTER TABLE foliar_fertilizer.r_qc_receiving_sheet_lines
  ADD COLUMN IF NOT EXISTS material_name TEXT NOT NULL DEFAULT '';