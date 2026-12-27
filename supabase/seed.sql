-- Seed canonical gaming platforms
insert into public.platforms (slug, name, short_name, manufacturer, accent_color, igdb_platform_id)
values
  ('ps5', 'PlayStation 5', 'PS5', 'Sony', '#0052CC', 167),
  ('ps4', 'PlayStation 4', 'PS4', 'Sony', '#003791', 48),
  ('xbox-series-x', 'Xbox Series X|S', 'XSX', 'Microsoft', '#107C41', 169),
  ('xbox-one', 'Xbox One', 'XB1', 'Microsoft', '#0E6A36', 49),
  ('pc', 'PC', 'PC', 'Multi', '#4B5563', 6),
  ('switch', 'Nintendo Switch', 'Switch', 'Nintendo', '#C43A2F', 130)
on conflict (slug) do nothing;
