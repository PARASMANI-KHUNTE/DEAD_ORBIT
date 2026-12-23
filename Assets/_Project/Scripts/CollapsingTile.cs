using System.Collections;
using UnityEngine;

namespace DeadOrbit
{
    public class CollapsingTile : MonoBehaviour
    {
        [SerializeField] private float shakeDuration = 0.6f;
        [SerializeField] private float resetDelay = 4.0f;
        [SerializeField] private float shakeMagnitude = 0.08f;

        private MeshRenderer meshRenderer;
        private Collider tileCollider;
        private Vector3 originalPosition;
        private bool isTriggered;

        private void Awake()
        {
            meshRenderer = GetComponent<MeshRenderer>();
            tileCollider = GetComponent<Collider>();
            originalPosition = transform.position;
        }

        private void OnTriggerEnter(Collider other)
        {
            if (!isTriggered && other.CompareTag("Player"))
            {
                StartCoroutine(CollapseRoutine());
            }
        }

        private IEnumerator CollapseRoutine()
        {
            isTriggered = true;
            float elapsed = 0f;

            while (elapsed < shakeDuration)
            {
                elapsed += Time.deltaTime;
                Vector3 jitter = new Vector3(
                    Random.Range(-shakeMagnitude, shakeMagnitude),
                    0f,
                    Random.Range(-shakeMagnitude, shakeMagnitude)
                );
                transform.position = originalPosition + jitter;
                yield return null;
            }

            transform.position = originalPosition;
            if (meshRenderer != null) meshRenderer.enabled = false;
            if (tileCollider != null) tileCollider.enabled = false;

            yield return new WaitForSeconds(resetDelay);

            if (meshRenderer != null) meshRenderer.enabled = true;
            if (tileCollider != null) tileCollider.enabled = true;
            isTriggered = false;
        }
    }
}
