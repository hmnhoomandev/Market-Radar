-- How job titles, and more employer names, are written on the pages. Stored values stay as the sources sent them.

-- A title without what every posting repeats or the page shows elsewhere: invisible characters, gender marks
-- ("(m/w/d)", "H/F", "all genders"), the workload ("80-100%"), reference numbers, and, in titles that are still
-- very long, notes in brackets. "(D/F)" stays: it names languages. A title of nothing else is kept as it is.
CREATE OR REPLACE FUNCTION radar_title(title text) RETURNS text LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE t text := title;
BEGIN
  t := regexp_replace(t, '[\u200B-\u200F\u2060\uFEFF\u00AD]', '', 'g');
  t := regexp_replace(t, '[\u00A0\u2000-\u200A\u202F\t\r\n]', ' ', 'g');
  t := regexp_replace(t, '[\u2010-\u2012\u2015\u2212]', '-', 'g');
  t := regexp_replace(t, '[\(\[][[:space:]]*ref\M[^\)\]]*[\)\]]', '', 'gi');
  -- Gender marks: in brackets, then bare. One of m, w, h must be there, so that "D/F" is not taken.
  t := regexp_replace(t, '[\(\[][[:space:]]*(?=[^\)\]]*[mwh])[mwfdxh*]([[:space:]]*[/|,.-][[:space:]]*[mwfdxahs*])+[[:space:]]*[\)\]]', '', 'gi');
  t := regexp_replace(t, '[\(\[][[:space:]]*(a|all|human|gn|mwd|mfd|all[[:space:]]+(genders?|humans?))[[:space:]]*[\)\]]', '', 'gi');
  t := regexp_replace(t, '(?<![[:alnum:]/])([mwh]/[mwfhd]|[fd]/[mwh])(/[mwfhdxa])*(?![[:alnum:]/])', '', 'gi');
  t := regexp_replace(t, '\mall[[:space:]]+genders\M', '', 'gi');
  -- Workload, with a word that only introduces it.
  t := regexp_replace(t, '\([[:space:]]*[0-9]{1,3}[[:space:]]*[-–—][[:space:]]*[0-9]{1,3}[[:space:]]*\)[[:space:]]*%', '', 'g');
  t := regexp_replace(t, '((?<![[:alnum:]])(à|pensum:?|workload:?)[[:space:]]*)?(?<![0-9.])(([1-9][0-9]|100)[[:space:]]*%?[[:space:]]*(-|–|—|to|bis)[[:space:]]*)?([1-9][0-9]|100)[[:space:]]*%([[:space:]]*pensum\M)?', '', 'gi');
  -- What is left of them: empty brackets, separators next to a bracket or doubled.
  t := regexp_replace(t, '[\(\[][[:space:],;/|.–—-]*[\)\]]', '', 'g');
  t := regexp_replace(t, '\([[:space:],;/|–—-]+', '(', 'g');
  t := regexp_replace(t, '[[:space:],;/|–—-]+\)', ')', 'g');
  t := regexp_replace(t, '[[:space:]]+', ' ', 'g');
  t := regexp_replace(t, ',( ?,)+', ',', 'g');
  t := regexp_replace(t, ' +,', ',', 'g');
  t := regexp_replace(t, ' ([-–—|/]) ([-–—|/] )+', ' \1 ', 'g');
  IF length(btrim(t)) > 80 THEN
    t := regexp_replace(t, '[\(\[][^\(\)\[\]]{30,}[\)\]]', '', 'g');
    t := regexp_replace(t, '[[:space:]]+', ' ', 'g');
  END IF;
  t := regexp_replace(t, '([[:space:]]+[-–—|/•+*&]+|[[:space:]]*[,:;|–—-])+[[:space:]]*$', '');
  t := regexp_replace(t, '^[[:space:]]*[-–—|/•+*&,:;]+[[:space:]]*', '');
  RETURN coalesce(nullif(btrim(t), ''), title);
END
$$;

-- As in 018, and further: a leading "@", more cost-centre codes ("C105 ", "CHE003 ", "CH | "), and the words of a
-- job board around the name ("... Karriere Jobs bei ...", "ACCA Careers").
CREATE OR REPLACE FUNCTION radar_employer_name(name text) RETURNS text LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE t text := name;
BEGIN
  IF t ~ '^[0-9[:space:]%./-]+$' THEN RETURN 'Unnamed employer'; END IF;
  t := regexp_replace(t, '^(@|CH[[:space:]]*\|[[:space:]]*)', '');
  t := regexp_replace(t, '^([A-Z]{2}[0-9]{2}[[:space:]]*-[[:space:]]*|([A-Z]{1,3}[0-9]{3}|[0-9]{4,5}|[0-9]{3}[a-z])[[:space:]]+|100[[:space:]]+(?=Banque ))', '');
  t := regexp_replace(t, '[[:space:]]+Karriere Jobs bei .*$', '');
  t := regexp_replace(t, '[[:space:]]+-[[:space:]]+Experienced professionals.*$', '');
  t := regexp_replace(t, '[[:space:]]+/[[:space:]]+Offres d''emploi .*$', '');
  t := regexp_replace(t, '([[:space:]]+|-)(Jobs|Careers)$', '');
  t := regexp_replace(t, '[[:space:]]+\(member\)$', '');
  RETURN coalesce(nullif(btrim(t), ''), name);
END
$$;
