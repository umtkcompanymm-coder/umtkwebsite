-- Rollback: Remove sample data seeded in 002

-- Remove sample announcements
DELETE FROM announcements WHERE title LIKE '%UMTK Real Estate%';

-- Remove sample about setting (only if it matches the seeded value)
DELETE FROM settings WHERE key = 'about' AND value LIKE '%UMTK Real Estate%';
