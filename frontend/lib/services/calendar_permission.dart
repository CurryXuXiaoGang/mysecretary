import 'package:flutter/foundation.dart';
import 'package:permission_handler/permission_handler.dart';

// iOS 同步要读取并删除本 App 写过的旧事件，只能申请完整访问；Android 申请写日历权限，同步时会一并申请读取
Permission calendarPermissionFor(TargetPlatform platform) =>
    platform == TargetPlatform.iOS ? Permission.calendarFullAccess : Permission.calendarWriteOnly;
