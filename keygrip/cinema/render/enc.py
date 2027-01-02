# Frames and sound into one MP4, with what Blender brings along. enc.join(folder, sound, out, w, h, fps, count)
import bpy, os
def join(folder, sound, out, w, h, fps, names, crf='PERC_LOSSLESS'):
    bpy.ops.wm.read_factory_settings(use_empty=True); s = bpy.context.scene; s.render.resolution_x, s.render.resolution_y, s.render.resolution_percentage = w, h, 100; s.render.fps = fps; s.frame_start, s.frame_end = 1, len(names); s.view_settings.view_transform = 'Standard'; s.view_settings.look = 'None'; s.render.use_sequencer = True; e = s.sequence_editor_create(); S = e.strips if hasattr(e, 'strips') else e.sequences
    q = S.new_image('film', os.path.join(folder, names[0]), 1, 1); [q.elements.append(n) for n in names[1:]]; q.frame_final_duration = len(names) if hasattr(q, 'frame_final_duration') else len(names)
    if sound: S.new_sound('sound', sound, 2, 1)
    i = s.render.image_settings
    if hasattr(i, 'media_type'): i.media_type = 'VIDEO'
    i.file_format = 'FFMPEG'; i.color_mode = 'RGB'; f = s.render.ffmpeg; f.format = 'MPEG4'; f.codec = 'H264'; f.constant_rate_factor = crf; f.ffmpeg_preset = 'GOOD'; f.gopsize = fps; f.audio_codec = 'AAC'; f.audio_bitrate = 320; f.audio_mixrate = 48000; f.audio_channels = 'STEREO'; s.render.filepath = out; s.render.use_file_extension = False; bpy.ops.render.render(animation=True)
