CREATE TABLE IF NOT EXISTS post_likes (
  id          SERIAL PRIMARY KEY,
  post_id     VARCHAR(100) NOT NULL,
  user_id     VARCHAR(100) NOT NULL,
  liked_at    TIMESTAMP DEFAULT NOW(),
  UNIQUE(post_id, user_id)  -- prevent duplicate likes
);

CREATE INDEX idx_post_likes_post_id ON post_likes(post_id);
CREATE INDEX idx_post_likes_user_id ON post_likes(user_id);

-- View to quickly check likes count per post
CREATE VIEW post_like_counts AS
  SELECT post_id, COUNT(*) AS total_likes
  FROM post_likes
  GROUP BY post_id;
