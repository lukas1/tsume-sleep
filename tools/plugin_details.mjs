// tools/plugin_details.mjs — dependency-free port of the Plugin Hub catalog
// builder's DETAILS.md handling, shared by the publishing validator and the
// unit tests.
//
// Upstream source (trusted copy, main branch at the time of writing):
// https://github.com/crosspoint-reader/crosspoint-plugin-hub/blob/main/tools/build_catalog.py
//   - GitHubClient.text_file(): fetches DETAILS.md with a hard cap of
//     MAX_DETAILS_SOURCE_BYTES (16 KiB); an oversized file raises
//     CatalogError, which discover_plugins() catches — the plugin is silently
//     dropped from the catalog. This is what happened to tsume-sleep v0.5.1
//     (its technical DETAILS.md was 16,470 bytes).
//   - markdown_details_to_html() / _details_inline(): render the markdown to
//     the on-device details HTML and enforce MAX_DETAILS_HTML_BYTES (24 KiB).
//
// The port below reproduces the upstream behaviour for the subset the
// renderer supports: paragraphs (consecutive non-blank, non-heading,
// non-list lines joined with single spaces), H1–H3 headings, "- " bullet
// lists, inline `code` (backticks stripped, not rendered), **bold** and
// *italic*. HTML escaping covers exactly the characters html.escape(quote=
// False) escapes: & < >. Everything else (tables, fenced code, links,
// images, nested lists) is passed through as paragraph text, matching
// upstream — unsupported syntax is not rejected, it may display literally.
// Known conservative difference: none known — Python's str.splitlines() also
// breaks on \v, \f, \x1c-\x1e, \u0085, \u2028, \u2029; the line splitter
// below covers all of those. A trailing newline yields one extra empty line
// in JS, which the render loop treats as a no-op, so rendered output is
// identical to upstream (verified byte-for-byte against build_catalog.py).

export const MAX_DETAILS_SOURCE_BYTES = 16 * 1024;   // upstream hard limit
export const MAX_DETAILS_HTML_BYTES = 24 * 1024;     // upstream hard limit
export const DETAILS_TARGET_BYTES = 2 * 1024;        // repo editorial budget

// Python html.escape(text, quote=False): only &, < and > are escaped, &
// first so the later replacements are not double-escaped.
function htmlEscape(text) {
  return text.replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

function detailsInline(text) {
  let rendered = htmlEscape(text.trim());
  rendered = rendered.replaceAll(/`([^`]+)`/g, '$1');
  rendered = rendered.replaceAll(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  rendered = rendered.replace(/(?<!\*)\*([^*]+)\*(?!\*)/g, '<em>$1</em>');
  return rendered;
}

// Matches Python str.splitlines(): \n \r \r\n \v \f \x1c \x1d \x1e \u0085
// \u2028 \u2029.
function splitLines(text) {
  return text.split(/\r\n|[\n\v\f\r\u001c\u001d\u001e\u0085\u2028\u2029]/);
}

// Port of upstream markdown_details_to_html(), minus the size checks (those
// are the caller's job here so the failure diagnostics stay actionable).
export function renderDetailsHtml(markdown) {
  const output = [];
  let paragraph = [];
  let inList = false;

  const flushParagraph = () => {
    if (paragraph.length) {
      output.push('<p>' + detailsInline(paragraph.join(' ')) + '</p>');
      paragraph = [];
    }
  };
  const closeList = () => {
    if (inList) {
      output.push('</ul>');
      inList = false;
    }
  };

  for (const rawLine of splitLines(markdown)) {
    const line = rawLine.trim();
    if (!line) {
      flushParagraph();
      closeList();
      continue;
    }

    const heading = line.match(/^(#{1,3})\s+(.+)$/);
    if (heading) {
      flushParagraph();
      closeList();
      const level = heading[1].length;
      output.push('<h' + level + '>' + detailsInline(heading[2]) + '</h' + level + '>');
      continue;
    }

    if (line.startsWith('- ')) {
      flushParagraph();
      if (!inList) {
        output.push('<ul>');
        inList = true;
      }
      output.push('<li>' + detailsInline(line.slice(2)) + '</li>');
      continue;
    }

    closeList();
    paragraph.push(line);
  }

  flushParagraph();
  closeList();
  return output.join('\n').trim() + '\n';
}

// Full local check of a DETAILS.md buffer, mirroring what the Hub does:
//   - upstream text_file(): valid UTF-8 and <= MAX_DETAILS_SOURCE_BYTES
//   - upstream markdown_details_to_html(): rendered HTML
//     <= MAX_DETAILS_HTML_BYTES
//   - repo policy: warn above the DETAILS_TARGET_BYTES editorial budget
//
// Returns { sourceBytes, htmlBytes, utf8Valid, errors[], warnings[] };
// htmlBytes is null when the source is not valid UTF-8 (nothing rendered).
export function checkDetailsBuffer(buf) {
  const errors = [];
  const warnings = [];
  const sourceBytes = buf.length;
  let text = null;
  try {
    // ignoreBOM: keep a leading U+FEFF as content, matching Python's
    // bytes.decode('utf-8') (the WHATWG default would strip it and understate
    // the rendered size by up to 3 bytes at the HTML boundary).
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(buf);
  } catch {
    // leave text null; reported below
  }
  const utf8Valid = text !== null;
  if (!utf8Valid) errors.push('DETAILS.md is not valid UTF-8');
  if (sourceBytes > MAX_DETAILS_SOURCE_BYTES) {
    errors.push('DETAILS.md source is ' + sourceBytes + ' bytes, over the Plugin Hub ' +
      'limit of ' + MAX_DETAILS_SOURCE_BYTES + ' bytes — the Hub would skip the plugin ' +
      'entirely (GitHubClient.text_file raises CatalogError)');
  }
  let htmlBytes = null;
  if (utf8Valid) {
    htmlBytes = Buffer.byteLength(renderDetailsHtml(text), 'utf8');
    if (htmlBytes > MAX_DETAILS_HTML_BYTES) {
      errors.push('rendered DETAILS.md HTML is ' + htmlBytes + ' bytes, over the Plugin Hub ' +
        'limit of ' + MAX_DETAILS_HTML_BYTES + ' bytes (source fits, but the rendered page ' +
        'does not — escaping and markup expand the text)');
    }
    if (sourceBytes > DETAILS_TARGET_BYTES) {
      warnings.push('DETAILS.md source is ' + sourceBytes + ' bytes, above this repository\'s ' +
        DETAILS_TARGET_BYTES + '-byte editorial target for the on-device description ' +
        '(upstream hard limit is ' + MAX_DETAILS_SOURCE_BYTES + ')');
    }
  }
  return { sourceBytes, htmlBytes, utf8Valid, errors, warnings };
}
