using UnityEngine;
using UnityEngine.InputSystem;

namespace DeadOrbit
{
    [RequireComponent(typeof(CharacterController))]
    public class PlayerController : MonoBehaviour
    {
        [Header("Movement")]
        [SerializeField] private float moveSpeed = 7.5f;
        [SerializeField] private float jumpHeight = 2.1f;
        [SerializeField] private float gravity = -24f;
        [SerializeField] private float coyoteTime = 0.1f;

        [Header("References")]
        [SerializeField] private Transform cameraTransform;

        private CharacterController controller;
        private Vector2 moveInput;
        private Vector3 velocity;
        private float coyoteTimer;
        private bool jumpQueued;

        private void Awake()
        {
            controller = GetComponent<CharacterController>();
            if (cameraTransform == null && Camera.main != null)
            {
                cameraTransform = Camera.main.transform;
            }
        }

        public void OnMove(InputAction.CallbackContext context)
        {
            moveInput = context.ReadValue<Vector2>();
        }

        public void OnJump(InputAction.CallbackContext context)
        {
            if (context.performed)
            {
                jumpQueued = true;
            }
        }

        public void SetVirtualMove(Vector2 value)
        {
            moveInput = Vector2.ClampMagnitude(value, 1f);
        }

        public void TriggerVirtualJump()
        {
            jumpQueued = true;
        }

        private void Update()
        {
            if (GameManager.Instance != null && GameManager.Instance.CurrentState != GameState.Playing)
            {
                return;
            }

            if (controller.isGrounded)
            {
                coyoteTimer = coyoteTime;
                if (velocity.y < 0f) velocity.y = -2f;
            }
            else
            {
                coyoteTimer -= Time.deltaTime;
            }

            Vector3 forward = cameraTransform ? cameraTransform.forward : Vector3.forward;
            Vector3 right = cameraTransform ? cameraTransform.right : Vector3.right;
            forward.y = 0f;
            right.y = 0f;
            forward.Normalize();
            right.Normalize();

            Vector3 moveDir = (forward * moveInput.y + right * moveInput.x);
            if (moveDir.sqrMagnitude > 0.01f)
            {
                transform.forward = Vector3.Slerp(transform.forward, moveDir.normalized, Time.deltaTime * 12f);
            }

            if (jumpQueued)
            {
                jumpQueued = false;
                if (coyoteTimer > 0f)
                {
                    velocity.y = Mathf.Sqrt(jumpHeight * -2f * gravity);
                    coyoteTimer = 0f;
                }
            }

            velocity.y += gravity * Time.deltaTime;
            Vector3 motion = moveDir * moveSpeed + Vector3.up * velocity.y;
            controller.Move(motion * Time.deltaTime);
        }

        public void Teleport(Vector3 position)
        {
            controller.enabled = false;
            transform.position = position;
            velocity = Vector3.zero;
            controller.enabled = true;
        }
    }
}
