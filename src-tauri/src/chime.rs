use crate::core::StudyChime;
use std::f64::consts::PI;
use std::sync::{Mutex, OnceLock};

/// Holds the active WAV buffer in memory while Windows `PlaySoundW(SND_MEMORY | SND_ASYNC)` plays it.
static ACTIVE_WAV: OnceLock<Mutex<Vec<u8>>> = OnceLock::new();

pub fn wave_data(chime: StudyChime) -> Vec<u8> {
    let (notes, decay): (&[(f64, f64)], f64) = match chime {
        StudyChime::Off => (&[], 2.5),
        StudyChime::Gentle => (&[(0.0, 659.25), (0.65, 783.99), (1.3, 987.77)], 2.5),
        StudyChime::Bell => (&[(0.0, 523.25), (0.8, 783.99)], 2.0),
        StudyChime::Marimba => (
            &[
                (0.0, 523.25),
                (0.5, 659.25),
                (1.0, 783.99),
                (1.6, 659.25),
            ],
            4.5,
        ),
        StudyChime::Rise => (
            &[
                (0.0, 440.0),
                (0.5, 554.37),
                (1.0, 659.25),
                (1.5, 880.0),
            ],
            3.2,
        ),
    };

    let rate: u32 = 44_100;
    let count: usize = (rate as f64 * 2.7) as usize;
    let mut pcm: Vec<u8> = Vec::with_capacity(count * 2);

    for index in 0..count {
        let t = index as f64 / rate as f64;
        let mut value = 0.0;
        for &(onset, frequency) in notes {
            let age = t - onset;
            if age >= 0.0 {
                let envelope = (age / 0.012).min(1.0)
                    * (-age * decay).exp()
                    * ((2.7 - t) / 0.15).min(1.0).max(0.0);
                value += 0.38
                    * envelope
                    * ((2.0 * PI * frequency * age).sin()
                        + 0.18 * (2.0 * PI * frequency * 2.0 * age).sin());
            }
        }
        let sample = (value.clamp(-1.0, 1.0) * 32767.0) as i16;
        pcm.extend_from_slice(&sample.to_le_bytes());
    }

    let pcm_len = pcm.len() as u32;
    let mut data = Vec::with_capacity(44 + pcm.len());
    data.extend_from_slice(b"RIFF");
    data.extend_from_slice(&(36u32 + pcm_len).to_le_bytes());
    data.extend_from_slice(b"WAVEfmt ");
    data.extend_from_slice(&16u32.to_le_bytes());
    data.extend_from_slice(&1u16.to_le_bytes()); // PCM
    data.extend_from_slice(&1u16.to_le_bytes()); // mono
    data.extend_from_slice(&rate.to_le_bytes());
    data.extend_from_slice(&(rate * 2).to_le_bytes());
    data.extend_from_slice(&2u16.to_le_bytes());
    data.extend_from_slice(&16u16.to_le_bytes());
    data.extend_from_slice(b"data");
    data.extend_from_slice(&pcm_len.to_le_bytes());
    data.extend_from_slice(&pcm);
    data
}

pub fn play_chime(chime: StudyChime) {
    if chime == StudyChime::Off {
        stop_chime();
        return;
    }
    let wav = wave_data(chime);
    let slot = ACTIVE_WAV.get_or_init(|| Mutex::new(Vec::new()));
    if let Ok(mut guard) = slot.lock() {
        stop_sound_raw();
        *guard = wav;
        play_sound_raw(&guard);
    }
}

pub fn stop_chime() {
    stop_sound_raw();
}

#[cfg(windows)]
fn play_sound_raw(wav: &[u8]) {
    use windows_sys::Win32::Media::Audio::{PlaySoundW, SND_ASYNC, SND_MEMORY, SND_NODEFAULT};
    unsafe {
        PlaySoundW(
            wav.as_ptr() as *const u16,
            std::ptr::null_mut(),
            SND_MEMORY | SND_ASYNC | SND_NODEFAULT,
        );
    }
}

#[cfg(windows)]
fn stop_sound_raw() {
    use windows_sys::Win32::Media::Audio::PlaySoundW;
    unsafe {
        PlaySoundW(std::ptr::null(), std::ptr::null_mut(), 0);
    }
}

#[cfg(not(windows))]
fn play_sound_raw(_wav: &[u8]) {}

#[cfg(not(windows))]
fn stop_sound_raw() {}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn generates_valid_wav_header_and_length() {
        let wav = wave_data(StudyChime::Gentle);
        assert_eq!(&wav[0..4], b"RIFF");
        assert_eq!(&wav[8..12], b"WAVE");
        assert_eq!(wav.len(), 44 + (44_100.0 * 2.7) as usize * 2);
    }
}
