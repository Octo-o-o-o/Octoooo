export const personalSaydoBusinessDDL=`
CREATE TABLE IF NOT EXISTS personal_saydo_business_jobs(
 id TEXT PRIMARY KEY,space_id TEXT NOT NULL,case_id TEXT NOT NULL,object_id TEXT NOT NULL UNIQUE,
 revision INTEGER NOT NULL,state TEXT NOT NULL CHECK(state IN('active','unknown','completed','revoked')),
 erased INTEGER NOT NULL DEFAULT 0,quarantined INTEGER NOT NULL DEFAULT 0
);
`;
