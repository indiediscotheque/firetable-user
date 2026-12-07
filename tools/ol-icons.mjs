// The email theme's icons (js/olskin.js, css/olskin.css): Fluent UI System
// Icons (github.com/microsoft/fluentui-system-icons, MIT), the set a mail
// program is drawn with. This writes css/olskin-icons.css: each icon as a
// mask (--oi-<name>), so it takes the colour of the words beside it, and a
// class (.oi-<name>) for the theme's own markup.
//
//   npm i --prefix /tmp/fluent @fluentui/svg-icons
//   node tools/ol-icons.mjs /tmp/fluent/node_modules/@fluentui/svg-icons/icons
//
// The package is 87 MB of pictures, so it isn't one of this repo's
// dependencies: point this at a copy when the list below changes, and commit
// the stylesheet it writes. Never deployed (tools/).
import { readFileSync, writeFileSync } from "fs";
import { join } from "path";

// name in the theme → the icon's file (without .svg)
const ICONS = {
  // the bar along the top
  waffle: "grid_dots_20_regular", search: "search_20_regular", bell: "alert_20_regular", teams: "people_team_20_regular",
  help: "question_circle_20_regular", gear: "settings_20_regular", tips: "lightbulb_20_regular", meet: "video_20_regular",
  // the apps down the left
  "app-mail": "mail_24_filled", "app-cal": "calendar_ltr_24_regular", "app-people": "people_24_regular", "app-people-on": "people_24_filled",
  "app-todo": "checkmark_circle_24_regular", "app-more": "apps_24_regular", "app-cloud": "cloud_24_regular", "app-mail-off": "mail_24_regular",
  // folders
  inbox: "mail_inbox_20_regular", "inbox-on": "mail_inbox_20_filled", drafts: "drafts_20_regular", sent: "send_20_regular",
  trash: "delete_20_regular", junk: "folder_prohibited_20_regular", archive: "archive_20_regular", note: "note_20_regular",
  folder: "folder_20_regular", history: "history_20_regular", group: "people_community_20_regular", star: "star_20_regular",
  "chev-down": "chevron_down_12_regular", "chev-right": "chevron_right_12_regular", caret: "chevron_down_16_regular", add: "add_20_regular",
  // the ribbon
  compose: "compose_20_regular", report: "shield_error_20_regular", sweep: "broom_20_regular", move: "folder_arrow_right_20_regular",
  reply: "arrow_reply_20_regular", "reply-all": "arrow_reply_all_20_regular", forward: "arrow_forward_20_regular",
  flag: "flag_20_regular", "flag-on": "flag_20_filled", pin: "pin_20_regular", clock: "clock_20_regular", "clock-on": "clock_20_filled",
  print: "print_20_regular", tag: "tag_20_regular", read: "mail_read_20_regular", unread: "mail_unread_20_regular", quick: "flash_20_regular",
  more: "more_horizontal_20_regular", "more-v": "more_vertical_20_regular", immersive: "immersive_reader_20_regular",
  aloud: "read_aloud_20_regular", "aloud-off": "speaker_mute_20_regular", sync: "arrow_sync_20_regular", refresh: "arrow_clockwise_20_regular",
  popout: "open_20_regular", window: "window_new_20_regular", maximize: "full_screen_maximize_20_regular", play: "play_20_filled", stop: "stop_20_filled",
  density: "text_density_20_regular", moon: "weather_moon_20_regular", "moon-on": "weather_moon_20_filled", pane: "panel_left_20_regular", undo: "arrow_undo_20_regular",
  // the list and the message
  filter: "filter_20_regular", sort: "arrow_sort_20_regular", select: "checkbox_unchecked_20_regular", menu: "navigation_20_regular",
  here: "presence_available_10_filled", away: "presence_away_10_filled",
  back: "arrow_left_20_regular", check: "checkmark_20_regular", close: "dismiss_20_regular", edit: "edit_20_regular",
  doc: "document_20_regular", image: "image_20_regular", attach: "attach_20_regular", emoji: "emoji_20_regular", gif: "gif_20_regular",
  like: "thumb_like_20_regular", "like-on": "thumb_like_20_filled", send: "send_20_filled", link: "link_20_regular",
  person: "person_20_regular", "person-add": "person_add_20_regular", shield: "shield_20_regular", shuffle: "arrow_shuffle_20_regular",
  up: "arrow_up_20_regular", download: "arrow_download_20_regular", library: "library_20_regular", merge: "merge_20_regular",
  headphones: "headphones_20_regular", calendar: "calendar_ltr_20_regular", chat: "chat_20_regular", mail: "mail_20_regular"
};

const dir = process.argv[2];
if (!dir) {
  console.error("usage: node tools/ol-icons.mjs <@fluentui/svg-icons/icons>");
  process.exit(1);
}

/** One icon as a data: address: its path alone, black (a mask only reads its shape). */
function dataUrl(file) {
  const svg = readFileSync(join(dir, file + ".svg"), "utf8");
  const box = (/viewBox="([^"]+)"/.exec(svg) || [])[1];
  const paths = [...svg.matchAll(/<path\b[^>]*\bd="([^"]+)"[^>]*>/g)].map((m) => m[1]);
  if (!box || !paths.length) throw new Error(file + ": no path found");
  const out = "<svg xmlns='http://www.w3.org/2000/svg' viewBox='" + box + "'>" + paths.map((d) => "<path d='" + d + "'/>").join("") + "</svg>";
  return "data:image/svg+xml," + out.replace(/#/g, "%23").replace(/</g, "%3C").replace(/>/g, "%3E");
}

const names = Object.keys(ICONS);
let css = "/* The email theme's icons: Fluent UI System Icons (MIT, github.com/microsoft/fluentui-system-icons).\n" +
  "   Written by tools/ol-icons.mjs: change the list there, not this file. */\n" +
  "body.ol-skin {\n";
for (const n of names) css += "    --oi-" + n + ': url("' + dataUrl(ICONS[n]) + '");\n';
css += "}\n";
for (const n of names) css += ".oi-" + n + " { --oi: var(--oi-" + n + "); }\n";
writeFileSync("css/olskin-icons.css", css);
console.log("css/olskin-icons.css: " + names.length + " icons, " + Math.round(css.length / 1024) + " KB");
