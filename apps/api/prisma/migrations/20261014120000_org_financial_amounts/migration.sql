-- Revenue and profit of large companies exceed 32-bit integers; double precision keeps whole euros exact.
ALTER TABLE "OrgFinancial" ALTER COLUMN "revenueEur" TYPE DOUBLE PRECISION, ALTER COLUMN "profitEur" TYPE DOUBLE PRECISION;
