/**
 * yt-resume.js — the room's YouTube song plays on when it pauses by itself.
 *
 * A listener leaves the room playing and walks away; a few minutes in the
 * song goes quiet while its progress bar runs on, and the stage offers
 * Listen live. Nothing on the site paused it: YouTube pauses a video for a
 * viewer who hasn't touched the page in a while, and headphones, a media key
 * or another device can pause it too. Live has no pause of its own, so the
 * song is started again, back in step with the room. Called by
 * firetable.media.onYouTubeState (js/player.js), which loads this the
 * first time the room's song pauses after playing.
 */
(function () {
  var m = firetable.media;
  /** When the room's song was last started again after pausing by itself */
  m._resumes = [];
  /** At most this many of those in RESUME_WINDOW_MS; past that, the pause stands and Listen live shows */
  m.RESUMES = 3;
  m.RESUME_WINDOW_MS = 60000;

  /**
   * The room's song paused by itself part way through, with nobody here
   * pausing it: YouTube's own pause for a viewer who hasn't touched the page
   * in a while, or headphones, a media key or another device taking the
   * sound. Live has no pause (Stop and Discover hand the player to
   * firetable.preview first, so they never land here), so it plays on, back
   * in step with the room (syncYouTube once it plays). A pause that keeps
   * coming back is left to stand, and the stage offers Listen live as before.
   * @returns {boolean} whether it was started again
   */
  m.selfResume = function () {
    var song = firetable.song;
    // (still paused: this file may have only just loaded)
    if (m.ytState !== 2 || firetable.preview || firetable.disableMediaPlayback || firetable.radioOn || !m.roomPlayed || !firetable.ytLoaded) return false;
    if (!song || song.type !== MEDIA_YOUTUBE || song.cid == 0 || m.songEnding()) return false;
    var data = player.getVideoData && player.getVideoData();
    if (data && data.video_id && data.video_id !== song.cid) return false;
    var now = Date.now();
    m._resumes = m._resumes.filter(function (t) { return now - t < m.RESUME_WINDOW_MS; });
    if (m._resumes.length >= m.RESUMES) return false;
    m._resumes.push(now);
    player.playVideo();
    return true;
  };
})();
