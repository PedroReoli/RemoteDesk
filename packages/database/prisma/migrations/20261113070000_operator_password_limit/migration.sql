CREATE TABLE "operator_password_limits" (
  "userId" TEXT PRIMARY KEY REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "attempts" INTEGER NOT NULL,
  "windowStart" TIMESTAMPTZ(6) NOT NULL
);
