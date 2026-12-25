use backend::services::enrichment_queue::{EnqueueError, EnrichmentJob, start_queue_for_tests};
use std::sync::Arc;
use tokio::sync::Mutex;
use tokio::time::{Duration, sleep};
use uuid::Uuid;

#[tokio::test]
async fn processes_jobs_across_batches() {
    let processed = Arc::new(Mutex::new(Vec::<Uuid>::new()));
    let queue = start_queue_for_tests(2, {
        let processed = processed.clone();
        move |job: EnrichmentJob| {
            let processed = processed.clone();
            async move {
                processed.lock().await.push(job.track_id);
            }
        }
    });

    let ids: Vec<Uuid> = Vec::from_fn(3, |_| Uuid::new_v4());
    for id in &ids {
        queue
            .enqueue(EnrichmentJob {
                geometry_revision: 0,
                track_id: *id,
                coordinates: vec![(0.0, 0.0)],
            })
            .await
            .unwrap();
    }

    sleep(Duration::from_millis(60)).await;

    let stored = processed.lock().await.clone();
    assert_eq!(stored, ids);
}

#[tokio::test]
async fn fails_when_queue_is_full() {
    let queue = start_queue_for_tests(1, |_job| async move {
        sleep(Duration::from_millis(30)).await;
    });

    queue
        .enqueue(EnrichmentJob {
            geometry_revision: 0,
            track_id: Uuid::new_v4(),
            coordinates: vec![(0.0, 0.0)],
        })
        .await
        .unwrap();

    let second = queue
        .try_enqueue(EnrichmentJob {
            geometry_revision: 0,
            track_id: Uuid::new_v4(),
            coordinates: vec![(1.0, 1.0)],
        })
        .await;

    assert_eq!(second, Err(EnqueueError::Full));
}

#[tokio::test]
async fn saturated_submission_waits_without_losing_work() {
    let release = Arc::new(tokio::sync::Notify::new());
    let queue = start_queue_for_tests(1, {
        let release = release.clone();
        move |_| {
            let release = release.clone();
            async move {
                release.notified().await;
            }
        }
    });
    let job = || EnrichmentJob {
        geometry_revision: 0,
        track_id: Uuid::new_v4(),
        coordinates: vec![(0., 0.)],
    };
    queue.enqueue(job()).await.unwrap();
    let pending = queue.enqueue(job());
    let mut pending = std::pin::pin!(pending);
    assert!(
        tokio::time::timeout(Duration::from_millis(60), &mut pending)
            .await
            .is_err(),
        "saturated submission must remain pending until capacity is free"
    );
    release.notify_one();
    tokio::time::timeout(Duration::from_secs(1), pending)
        .await
        .unwrap()
        .unwrap();
    release.notify_one();
}

#[tokio::test]
async fn cancelling_a_waiting_submission_does_not_consume_capacity() {
    let release = Arc::new(tokio::sync::Notify::new());
    let queue = start_queue_for_tests(1, {
        let release = release.clone();
        move |_| {
            let release = release.clone();
            async move {
                release.notified().await;
            }
        }
    });
    let job = || EnrichmentJob {
        geometry_revision: 0,
        track_id: Uuid::new_v4(),
        coordinates: vec![(0., 0.)],
    };
    queue.enqueue(job()).await.unwrap();
    assert!(
        tokio::time::timeout(Duration::from_millis(30), queue.enqueue(job()))
            .await
            .is_err()
    );
    assert_eq!(queue.depth(), 1);
    release.notify_one();
    tokio::time::timeout(Duration::from_secs(1), queue.enqueue(job()))
        .await
        .unwrap()
        .unwrap();
    release.notify_one();
}
