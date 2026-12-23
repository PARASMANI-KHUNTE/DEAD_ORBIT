using UnityEngine;

namespace DeadOrbit
{
    public class CameraFollow : MonoBehaviour
    {
        [SerializeField] private Transform target;
        [SerializeField] private Vector3 offset = new Vector3(0f, 8.2f, -11.5f);
        [SerializeField] private float smoothTime = 0.18f;

        private Vector3 currentVelocity;

        private void LateUpdate()
        {
            if (target == null) return;

            Vector3 desiredPosition = target.position + offset;
            transform.position = Vector3.SmoothDamp(transform.position, desiredPosition, ref currentVelocity, smoothTime);
            transform.LookAt(target.position + Vector3.up * 1.1f);
        }
    }
}
