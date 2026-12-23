using System;
using UnityEngine;

namespace DeadOrbit
{
    [RequireComponent(typeof(BoxCollider))]
    public class LogTrigger : MonoBehaviour
    {
        [TextArea(2, 4)]
        [SerializeField] private string message;

        public static event Action<string> OnLogTriggered;

        private bool hasFired;

        private void Reset()
        {
            BoxCollider box = GetComponent<BoxCollider>();
            box.isTrigger = true;
        }

        private void OnTriggerEnter(Collider other)
        {
            if (hasFired || !other.CompareTag("Player")) return;
            hasFired = true;
            OnLogTriggered?.Invoke(message);
            gameObject.SetActive(false);
        }
    }
}
