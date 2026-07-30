use std::fs;
use std::path::PathBuf;
use symphonia::core::audio::SampleBuffer;
use symphonia::core::codecs::DecoderOptions;
use symphonia::core::errors::Error;
use symphonia::core::formats::FormatOptions;
use symphonia::core::io::MediaSourceStream;
use symphonia::core::meta::MetadataOptions;
use symphonia::core::probe::Hint;
use whisper_rs::{FullParams, SamplingStrategy, WhisperContext, WhisperContextParameters};

const MODEL_URL: &str = "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.en.bin";

#[derive(Debug)]
pub enum AudioSolverError {
    ModelDownloadError(String),
    NetworkError(String),
    AudioDecodeError(String),
    InferenceError(String),
}

impl From<reqwest::Error> for AudioSolverError {
    fn from(e: reqwest::Error) -> Self {
        AudioSolverError::NetworkError(e.to_string())
    }
}

pub async fn get_model_path() -> Result<PathBuf, AudioSolverError> {
    let mut model_dir = dirs::home_dir().ok_or_else(|| AudioSolverError::ModelDownloadError("Could not find home directory".to_string()))?;
    model_dir.push(".lead_scraper");
    model_dir.push("models");

    if !model_dir.exists() {
        fs::create_dir_all(&model_dir).map_err(|e| AudioSolverError::ModelDownloadError(e.to_string()))?;
    }

    let model_path = model_dir.join("ggml-base.en.bin");

    if !model_path.exists() {
        println!("Downloading Whisper model (base.en, ~142MB)...");
        let response = reqwest::get(MODEL_URL).await?;
        if !response.status().is_success() {
            return Err(AudioSolverError::ModelDownloadError(format!("Failed to download model: {}", response.status())));
        }
        let bytes = response.bytes().await?;
        fs::write(&model_path, bytes).map_err(|e| AudioSolverError::ModelDownloadError(e.to_string()))?;
        println!("Model downloaded successfully.");
    }

    Ok(model_path)
}

pub async fn solve_audio_challenge(audio_url: &str) -> Result<String, AudioSolverError> {
    // 1. Download the MP3 audio
    let response = reqwest::get(audio_url).await?;
    let audio_bytes = response.bytes().await?;

    // 2. Decode MP3 to 16kHz Mono PCM using symphonia
    let pcm_data = decode_audio(&audio_bytes)?;

    // 3. Load Whisper model
    let model_path = get_model_path().await?;
    
    // 4. Run Inference
    let ctx = WhisperContext::new_with_params(
        model_path.to_str().unwrap(),
        WhisperContextParameters::default(),
    )
    .map_err(|e| AudioSolverError::InferenceError(e.to_string()))?;

    let mut state = ctx.create_state().map_err(|e| AudioSolverError::InferenceError(e.to_string()))?;
    
    let mut params = FullParams::new(SamplingStrategy::Greedy { best_of: 1 });
    // Optimize for fast transcription
    let num_threads = std::thread::available_parallelism().map(|n| n.get()).unwrap_or(2) as i32;
    params.set_n_threads(std::cmp::min(4, num_threads));
    params.set_translate(false);
    params.set_language(Some("en"));
    params.set_print_special(false);
    params.set_print_progress(false);
    params.set_print_realtime(false);
    params.set_print_timestamps(false);

    state.full(params, &pcm_data).map_err(|e| AudioSolverError::InferenceError(e.to_string()))?;

    let num_segments = state.full_n_segments().map_err(|e| AudioSolverError::InferenceError(e.to_string()))?;
    
    let mut transcription = String::new();
    for i in 0..num_segments {
        if let Ok(segment) = state.full_get_segment_text(i) {
            transcription.push_str(&segment);
        }
    }

    // Clean up transcription (remove punctuation, lower case, keep only alphanumeric)
    let cleaned = transcription
        .to_lowercase()
        .chars()
        .filter(|c| c.is_alphanumeric() || c.is_whitespace())
        .collect::<String>();
        
    let final_text = cleaned.trim().to_string();

    Ok(final_text)
}

fn decode_audio(bytes: &[u8]) -> Result<Vec<f32>, AudioSolverError> {
    // Symphonia audio decoding pipeline
    let mss = MediaSourceStream::new(Box::new(std::io::Cursor::new(bytes.to_vec())), Default::default());
    let hint = Hint::new();
    let format_opts = FormatOptions::default();
    let metadata_opts = MetadataOptions::default();
    let dec_opts = DecoderOptions::default();

    let mut probed = symphonia::default::get_probe()
        .format(&hint, mss, &format_opts, &metadata_opts)
        .map_err(|e| AudioSolverError::AudioDecodeError(format!("Format probe error: {}", e)))?;

    let format = &mut probed.format;
    let track = format.default_track().ok_or_else(|| AudioSolverError::AudioDecodeError("No default track".to_string()))?;
    
    let mut decoder = symphonia::default::get_codecs()
        .make(&track.codec_params, &dec_opts)
        .map_err(|e| AudioSolverError::AudioDecodeError(format!("Decoder create error: {}", e)))?;

    let mut sample_buffer = None;
    let mut pcm_data = Vec::new();

    loop {
        let packet = match format.next_packet() {
            Ok(packet) => packet,
            Err(Error::ResetRequired) => {
                decoder.reset();
                continue;
            }
            Err(Error::IoError(_)) => break, // EOF
            Err(e) => return Err(AudioSolverError::AudioDecodeError(format!("Packet error: {}", e))),
        };

        match decoder.decode(&packet) {
            Ok(audio_buf) => {
                let spec = *audio_buf.spec();
                let duration = audio_buf.capacity() as u64;

                if sample_buffer.is_none() {
                    sample_buffer = Some(SampleBuffer::<f32>::new(duration, spec));
                }

                if let Some(buf) = &mut sample_buffer {
                    buf.copy_interleaved_ref(audio_buf);
                    
                    // We only want mono. If stereo, take channel 0.
                    let samples = buf.samples();
                    let channels = spec.channels.count();
                    
                    for chunk in samples.chunks(channels) {
                        pcm_data.push(chunk[0]); // Take first channel (mono)
                    }
                }
            }
            Err(Error::DecodeError(_)) => (), // Skip bad frames
            Err(e) => return Err(AudioSolverError::AudioDecodeError(format!("Decode error: {}", e))),
        }
    }

    Ok(pcm_data)
}
