use crate::{db, metrics, track_utils::ElevationEnrichmentService};
use sqlx::PgPool;
use std::sync::Arc;
use std::time::Instant;
use tracing::{debug, error, info};
use uuid::Uuid;

/// Canonical outcome of an elevation enrichment run.
///
/// Both the HTTP handler and the background queue match on this to decide
/// what metrics to emit and what HTTP response to return.
#[derive(Debug, PartialEq)]
pub enum EnrichmentOutcome {
    /// Elevation + slope persisted successfully.
    Success {
        gain: Option<f32>,
        loss: Option<f32>,
    },
    /// The upstream elevation API failed.
    FailedRemote,
    /// The DB write of elevation data failed.
    FailedUpdateDb,
}

/// Unified enrichment pipeline: call remote API → persist → slope.
///
/// This is the **single** place that does all three steps + records metrics.
/// The HTTP handler (`handlers::tracks::enrich_elevation`) and the background
/// queue (`services::enrichment_queue::run_enrichment_job`) both delegate here.
/// Run work for the geometry version captured when it was requested.
pub async fn run_enrichment(
    pool: &Arc<PgPool>,
    track_id: Uuid,
    coordinates: Vec<(f64, f64)>,
    revision: i64,
) -> EnrichmentOutcome {
    let _task_guard = metrics::BackgroundTaskGuard::new();
    let enrich_start = Instant::now();
    debug!(track_id = %track_id, endpoint = "enrichment", "starting enrichment");
    // 1. Call remote API
    let enrichment_service = ElevationEnrichmentService::new();
    let enrichment_result = match enrichment_service
        .enrich_track_elevation(coordinates.clone())
        .await
    {
        Ok(r) => r,
        Err(e) => {
            error!(track_id = %track_id, "elevation API failed: {e}");
            let elapsed = enrich_start.elapsed().as_secs_f64();
            metrics::record_track_enrich_status("failed_remote");
            metrics::observe_track_enrich_duration("failed_remote", elapsed);
            return EnrichmentOutcome::FailedRemote;
        }
    };

    let slope_start = Instant::now();
    let has_slope = enrichment_result.elevation_profile.is_some();
    let slope = enrichment_result.elevation_profile.as_ref().map(|profile| {
        crate::track_utils::slope::recalculate_slope_metrics(
            &coordinates,
            profile,
            &format!("Track {track_id}"),
        )
    });
    let slope = match slope {
        Some(s) => db::UpdateSlopeParams {
            slope_min: s.slope_min,
            slope_max: s.slope_max,
            slope_avg: s.slope_avg,
            slope_histogram: s.slope_histogram,
            slope_segments: s.slope_segments,
        },
        None => db::UpdateSlopeParams {
            slope_min: None,
            slope_max: None,
            slope_avg: None,
            slope_histogram: None,
            slope_segments: None,
        },
    };
    match db::update_track_enrichment(
        pool,
        track_id,
        &coordinates,
        revision,
        db::UpdateElevationParams {
            elevation_gain: enrichment_result.metrics.elevation_gain,
            elevation_loss: enrichment_result.metrics.elevation_loss,
            elevation_min: enrichment_result.metrics.elevation_min,
            elevation_max: enrichment_result.metrics.elevation_max,
            elevation_enriched: true,
            elevation_enriched_at: Some(enrichment_result.enriched_at.naive_utc()),
            elevation_dataset: Some(enrichment_result.dataset.clone()),
            elevation_profile: enrichment_result.elevation_profile.clone(),
            elevation_api_calls: enrichment_result.api_calls_used,
        },
        slope,
    )
    .await
    {
        Ok(true) => {
            if has_slope {
                metrics::observe_slope_recalc("success", slope_start.elapsed().as_secs_f64());
            }
        }
        outcome => {
            error!(track_id=%track_id, ?outcome, "enrichment was not committed (stale geometry or database failure)");
            metrics::record_track_enrich_status("failed_update_db");
            return EnrichmentOutcome::FailedUpdateDb;
        }
    }

    // 4. Record success
    let elapsed = enrich_start.elapsed().as_secs_f64();
    metrics::record_track_enrich_status("success");
    metrics::observe_track_enrich_duration("success", elapsed);

    info!(
        track_id = %track_id,
        gain_m = enrichment_result.metrics.elevation_gain.unwrap_or(0.0),
        loss_m = enrichment_result.metrics.elevation_loss.unwrap_or(0.0),
        "enrichment completed"
    );

    EnrichmentOutcome::Success {
        gain: enrichment_result.metrics.elevation_gain,
        loss: enrichment_result.metrics.elevation_loss,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn outcome_variants_are_distinct() {
        let a = EnrichmentOutcome::Success {
            gain: None,
            loss: None,
        };
        let b = EnrichmentOutcome::FailedRemote;
        let c = EnrichmentOutcome::FailedUpdateDb;

        assert_ne!(a, b);
        assert_ne!(a, c);
        assert_ne!(b, c);
    }

    #[test]
    fn success_preserves_gain_loss() {
        let outcome = EnrichmentOutcome::Success {
            gain: Some(42.0),
            loss: Some(17.0),
        };
        match outcome {
            EnrichmentOutcome::Success { gain, loss } => {
                assert_eq!(gain, Some(42.0_f32));
                assert_eq!(loss, Some(17.0_f32));
            }
            _ => panic!("expected Success"),
        }
    }
}
