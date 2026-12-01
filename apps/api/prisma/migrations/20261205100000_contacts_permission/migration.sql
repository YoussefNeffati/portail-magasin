-- Annuaire des contacts commun à tous les espaces : droit dédié, administrateur par défaut.
INSERT INTO "PermissionGrant" ("role", "permission", "updatedAt") VALUES
  ('ADMIN', 'contacts.edit', CURRENT_TIMESTAMP);
