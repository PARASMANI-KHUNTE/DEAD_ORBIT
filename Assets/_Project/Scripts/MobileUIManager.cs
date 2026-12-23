using UnityEngine;

namespace DeadOrbit
{
    public class MobileUIManager : MonoBehaviour
    {
        [SerializeField] private CanvasGroup mobileControlsGroup;
        [SerializeField] private bool forceShowInEditor = false;

        private void Start()
        {
            if (mobileControlsGroup == null) return;

            bool showMobile = Application.isMobilePlatform;
#if UNITY_EDITOR
            if (forceShowInEditor) showMobile = true;
#endif
            mobileControlsGroup.alpha = showMobile ? 1f : 0f;
            mobileControlsGroup.interactable = showMobile;
            mobileControlsGroup.blocksRaycasts = showMobile;
        }
    }
}
