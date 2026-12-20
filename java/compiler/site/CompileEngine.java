package site;

import java.io.File;
import java.util.ArrayList;
import java.util.List;

import org.teavm.backend.javascript.JSModuleType;
import org.teavm.tooling.ConsoleTeaVMToolLog;
import org.teavm.tooling.TeaVMProblemRenderer;
import org.teavm.tooling.TeaVMTargetType;
import org.teavm.tooling.TeaVMTool;
import org.teavm.vm.TeaVMOptimizationLevel;

/** Makes one JavaScript module of a class and of all it reaches: main class, module, and the class path. */
public final class CompileEngine {
	private CompileEngine() {
	}

	public static void main(String[] args) throws Exception {
		File module = new File(args[1]);
		List<File> classPath = new ArrayList<>();
		for (String entry : args[2].split(File.pathSeparator)) {
			classPath.add(new File(entry));
		}
		var log = new ConsoleTeaVMToolLog(false);
		TeaVMTool tool = new TeaVMTool();
		tool.setLog(log);
		tool.setTargetType(TeaVMTargetType.JAVASCRIPT);
		tool.setJsModuleType(JSModuleType.ES2015);
		tool.setOptimizationLevel(TeaVMOptimizationLevel.ADVANCED);
		tool.setObfuscated(args.length < 4);
		tool.setMainClass(args[0]);
		tool.setClassPath(classPath);
		tool.setTargetDirectory(module.getParentFile());
		tool.setTargetFileName(module.getName());
		tool.generate();
		// A class or a method that is not there is told with the way that leads to it.
		TeaVMProblemRenderer.describeProblems(tool.getDependencyInfo().getCallGraph(), tool.getProblemProvider(), log);
		if (!tool.getProblemProvider().getSevereProblems().isEmpty()) {
			System.exit(1);
		}
	}
}
