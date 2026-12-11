-- Tablas del sistema anterior (vacías). Ejecutar una sola vez:
--   sudo -u postgres psql -d innlab -f deploy/borrar_tablas_viejas.sql
DROP TABLE IF EXISTS data_disp, pruebas, sensores, dispositivos, tipo_prueba, bancos CASCADE;
