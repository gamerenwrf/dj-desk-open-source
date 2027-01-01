-- Internal security counters, intentionally excluded from data and backup APIs.
-- The bucket is a keyed digest, never the visitor's raw network address.
CREATE TABLE login_rate_limits (
    window_start INTEGER NOT NULL,
    bucket TEXT NOT NULL CHECK (length(bucket) = 64),
    attempts INTEGER NOT NULL CHECK (attempts BETWEEN 1 AND 8),
    PRIMARY KEY (window_start, bucket)
) STRICT;
